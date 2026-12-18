import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DYNAMODB_INDEXES, DynamoRepository, KeyBuilder } from '../../config/dynamodb';
import type { BundleStatus, ItemType } from '../../types/common.types';
import type { BundleRecord, QrTokenPointerRecord } from './bundles.types';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

function mapBundleRecord(item: Record<string, unknown>): BundleRecord {
  return {
    bundleId: String(item.bundleId ?? ''),
    centerId: String(item.centerId ?? ''),
    ...(typeof item.donationId === 'string' ? { donationId: item.donationId } : {}),
    itemType: item.itemType as ItemType,
    quantity: Number(item.quantity ?? 0),
    status: (item.status as BundleStatus) ?? 'AVAILABLE',
    qrTokenId: String(item.qrTokenId ?? ''),
    createdAt: String(item.createdAt ?? ''),
    updatedAt: String(item.updatedAt ?? ''),
  };
}

function mapQrTokenPointer(item: Record<string, unknown>): QrTokenPointerRecord {
  return {
    qrTokenId: String(item.qrTokenId ?? ''),
    bundleId: String(item.bundleId ?? ''),
    centerId: String(item.centerId ?? ''),
    createdAt: String(item.createdAt ?? ''),
  };
}

export class BundlesRepository {
  private readonly db: DynamoRepository;

  constructor(db = new DynamoRepository()) {
    this.db = db;
  }

  async createBundle(
    bundle: BundleRecord,
    createdBy: string,
    expectedAvailable: number,
  ): Promise<void> {
    const tableName = this.db.getTableName();
    const centreKey = KeyBuilder.centre(bundle.centerId);
    const stockKey = KeyBuilder.centreStock(bundle.centerId, bundle.itemType);
    const bundleKey = KeyBuilder.bundle(bundle.bundleId);
    const qrTokenKey = KeyBuilder.qrToken(bundle.qrTokenId);

    const transactItems: TransactItem[] = [
      // Index 0: atomically verify centre exists and remains ACTIVE
      {
        ConditionCheck: {
          TableName: tableName,
          Key: centreKey,
          ConditionExpression: 'attribute_exists(PK) AND #status = :activeStatus',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':activeStatus': 'ACTIVE' },
        },
      },
      // Index 1: atomically enforce available - bundledQuantity >= q and increment bundledQuantity
      {
        Update: {
          TableName: tableName,
          Key: stockKey,
          UpdateExpression:
            'SET bundledQuantity = if_not_exists(bundledQuantity, :zero) + :qty, updatedAt = :now',
          ConditionExpression:
            'attribute_exists(PK) AND available >= :minAvailable AND (attribute_not_exists(bundledQuantity) OR bundledQuantity <= :maxBundled)',
          ExpressionAttributeValues: {
            ':zero': 0,
            ':qty': bundle.quantity,
            ':now': bundle.updatedAt,
            ':minAvailable': expectedAvailable,
            ':maxBundled': expectedAvailable - bundle.quantity,
          },
        },
      },
      // Index 2: create authoritative bundle record
      {
        Put: {
          TableName: tableName,
          Item: {
            ...bundleKey,
            entityType: 'BUNDLE',
            GSI1PK: `CENTER#${bundle.centerId}#BUNDLES`,
            GSI1SK: `BUNDLE#${bundle.createdAt}#${bundle.bundleId}`,
            createdBy,
            ...bundle,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      // Index 3: store immutable QR token pointer (no mutable status or PII)
      {
        Put: {
          TableName: tableName,
          Item: {
            ...qrTokenKey,
            entityType: 'BUNDLE_QR_TOKEN',
            qrTokenId: bundle.qrTokenId,
            bundleId: bundle.bundleId,
            centerId: bundle.centerId,
            createdAt: bundle.createdAt,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];

    // Index 4 (optional): atomically verify referenced donation is ADDED_TO_INVENTORY at this centre
    if (bundle.donationId) {
      transactItems.push({
        ConditionCheck: {
          TableName: tableName,
          Key: KeyBuilder.donation(bundle.donationId),
          ConditionExpression:
            'attribute_exists(PK) AND #status = :addedToInventoryStatus AND centerId = :centerId',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':addedToInventoryStatus': 'ADDED_TO_INVENTORY',
            ':centerId': bundle.centerId,
          },
        },
      });
    }

    await this.db.transactWrite(transactItems);
  }

  async getBundleById(bundleId: string): Promise<BundleRecord | null> {
    const item = await this.db.getItem<Record<string, unknown>>(KeyBuilder.bundle(bundleId));
    return item ? mapBundleRecord(item) : null;
  }

  async getQrTokenPointer(qrTokenId: string): Promise<QrTokenPointerRecord | null> {
    const item = await this.db.getItem<Record<string, unknown>>(KeyBuilder.qrToken(qrTokenId));
    return item ? mapQrTokenPointer(item) : null;
  }

  async getBundleByQrToken(qrTokenId: string): Promise<BundleRecord | null> {
    const pointer = await this.getQrTokenPointer(qrTokenId);
    if (!pointer) {
      return null;
    }
    return this.getBundleById(pointer.bundleId);
  }

  async listBundlesByCentre(
    centerId: string,
    limit: number,
    exclusiveStartKey?: Record<string, unknown>,
  ): Promise<{ items: BundleRecord[]; lastEvaluatedKey?: Record<string, unknown> }> {
    const result = await this.db.queryItems<Record<string, unknown>>({
      IndexName: DYNAMODB_INDEXES.GSI1.name,
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': `CENTER#${centerId}#BUNDLES`,
        ':skPrefix': 'BUNDLE#',
      },
      ScanIndexForward: false,
      Limit: limit,
      ExclusiveStartKey: exclusiveStartKey,
    });

    return {
      items: result.items.map(mapBundleRecord),
      lastEvaluatedKey: result.lastEvaluatedKey,
    };
  }
}
