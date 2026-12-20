import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DynamoRepository, KeyBuilder } from '../config/dynamodb';
import type { BundleStatus, ItemType } from '../types/common.types';
import { ApiError } from '../utils/ApiError';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

export interface BundleRecord {
  bundleId: string;
  centerId: string;
  itemType: ItemType;
  quantity: number;
  status: BundleStatus;
  qrTokenId: string;
  custodyVolunteerId?: string;
}

/**
 * Integration boundary with Track D (Bundles & QR infrastructure).
 * Keeps Track B decoupled from QR token generation while allowing atomic
 * custody updates inside pickup / reservation / delivery transactions.
 */
export interface BundleVerificationPort {
  getBundle(bundleId: string): Promise<BundleRecord | null>;
  verifyQrToken(params: {
    bundleId: string;
    qrTokenId: string;
    expectedCenterId: string;
    expectedStatus: BundleStatus;
  }): Promise<BundleRecord>;
  buildBundleStatusUpdateItem(params: {
    bundleId: string;
    expectedStatus: BundleStatus;
    nextStatus: BundleStatus;
    custodyVolunteerId?: string;
    timestamp: string;
  }): TransactItem;
}

export class DynamoBundleVerificationAdapter implements BundleVerificationPort {
  private readonly db: DynamoRepository;

  constructor(db = new DynamoRepository()) {
    this.db = db;
  }

  async getBundle(bundleId: string): Promise<BundleRecord | null> {
    const item = await this.db.getItem<Record<string, unknown>>(KeyBuilder.bundle(bundleId));
    if (!item) {
      return null;
    }
    return {
      bundleId: String(item.bundleId ?? bundleId),
      centerId: String(item.centerId ?? ''),
      itemType: item.itemType as ItemType,
      quantity: Number(item.quantity ?? 0),
      status: item.status as BundleStatus,
      qrTokenId: String(item.qrTokenId ?? ''),
      ...(typeof item.custodyVolunteerId === 'string'
        ? { custodyVolunteerId: item.custodyVolunteerId }
        : {}),
    };
  }

  async verifyQrToken(params: {
    bundleId: string;
    qrTokenId: string;
    expectedCenterId: string;
    expectedStatus: BundleStatus;
  }): Promise<BundleRecord> {
    const bundle = await this.getBundle(params.bundleId);
    if (!bundle) {
      throw ApiError.notFound(`Bundle ${params.bundleId} not found`);
    }
    if (bundle.centerId !== params.expectedCenterId) {
      throw ApiError.conflict('Bundle does not belong to the reservation centre', 'STATE_CONFLICT');
    }
    if (bundle.status === 'PICKED_UP' || bundle.status === 'DELIVERED') {
      throw ApiError.conflict('Bundle QR code has already been scanned', 'ALREADY_SCANNED');
    }
    if (bundle.status !== params.expectedStatus) {
      throw ApiError.conflict(
        `Bundle is in status ${bundle.status}, expected ${params.expectedStatus}`,
        'STATE_CONFLICT',
      );
    }
    if (!bundle.qrTokenId || bundle.qrTokenId !== params.qrTokenId) {
      throw ApiError.invalidRequest('Invalid bundle QR token');
    }
    return bundle;
  }

  buildBundleStatusUpdateItem(params: {
    bundleId: string;
    expectedStatus: BundleStatus;
    nextStatus: BundleStatus;
    custodyVolunteerId?: string;
    timestamp: string;
  }): TransactItem {
    const setParts = ['#status = :nextStatus', 'updatedAt = :now'];
    const exprValues: Record<string, unknown> = {
      ':expectedStatus': params.expectedStatus,
      ':nextStatus': params.nextStatus,
      ':now': params.timestamp,
    };

    if (params.custodyVolunteerId !== undefined) {
      setParts.push('custodyVolunteerId = :custodyVolunteerId');
      exprValues[':custodyVolunteerId'] = params.custodyVolunteerId;
    }

    return {
      Update: {
        TableName: this.db.getTableName(),
        Key: KeyBuilder.bundle(params.bundleId),
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: exprValues,
      },
    };
  }
}
