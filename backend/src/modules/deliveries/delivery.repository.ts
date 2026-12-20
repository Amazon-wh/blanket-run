import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DynamoRepository, KeyBuilder } from '../../config/dynamodb';
import type { DeliveryStatus, ItemType } from '../../types/common.types';
import type { DeliveryRecord } from './delivery.types';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

function mapDelivery(item: Record<string, unknown>): DeliveryRecord {
  return {
    deliveryId: String(item.deliveryId ?? ''),
    reservationId: String(item.reservationId ?? ''),
    requestId: String(item.requestId ?? ''),
    centerId: String(item.centerId ?? ''),
    shelterId: String(item.shelterId ?? ''),
    volunteerId: String(item.volunteerId ?? ''),
    ...(typeof item.bundleId === 'string' ? { bundleId: item.bundleId } : {}),
    itemType: item.itemType as ItemType,
    quantity: Number(item.quantity ?? 0),
    ...(item.deliveredQuantity !== undefined
      ? { deliveredQuantity: Number(item.deliveredQuantity) }
      : {}),
    ...(item.remainingQuantity !== undefined
      ? { remainingQuantity: Number(item.remainingQuantity) }
      : {}),
    status: item.status as DeliveryStatus,
    ...(typeof item.custodyVolunteerId === 'string'
      ? { custodyVolunteerId: item.custodyVolunteerId }
      : {}),
    ...(typeof item.scannedQrTokenId === 'string'
      ? { scannedQrTokenId: item.scannedQrTokenId }
      : {}),
    ...(typeof item.pickedUpAt === 'string' ? { pickedUpAt: item.pickedUpAt } : {}),
    ...(typeof item.pickedUpBy === 'string' ? { pickedUpBy: item.pickedUpBy } : {}),
    ...(typeof item.deliveredAt === 'string' ? { deliveredAt: item.deliveredAt } : {}),
    ...(typeof item.confirmedBy === 'string' ? { confirmedBy: item.confirmedBy } : {}),
    ...(typeof item.completionNotes === 'string'
      ? { completionNotes: item.completionNotes }
      : {}),
    ...(typeof item.failureReason === 'string' ? { failureReason: item.failureReason } : {}),
    createdAt: String(item.createdAt ?? ''),
    updatedAt: String(item.updatedAt ?? ''),
  };
}

export class DeliveryRepository {
  private readonly db: DynamoRepository;

  constructor(db = new DynamoRepository()) {
    this.db = db;
  }

  async getDeliveryById(deliveryId: string): Promise<DeliveryRecord | null> {
    const item = await this.db.getItem<Record<string, unknown>>(KeyBuilder.delivery(deliveryId));
    return item ? mapDelivery(item) : null;
  }

  buildInitialDeliveryPutItem(params: {
    deliveryId: string;
    reservationId: string;
    requestId: string;
    centerId: string;
    shelterId: string;
    volunteerId: string;
    bundleId?: string;
    itemType: ItemType;
    quantity: number;
    timestamp: string;
  }): TransactItem {
    const record: DeliveryRecord = {
      deliveryId: params.deliveryId,
      reservationId: params.reservationId,
      requestId: params.requestId,
      centerId: params.centerId,
      shelterId: params.shelterId,
      volunteerId: params.volunteerId,
      ...(params.bundleId ? { bundleId: params.bundleId } : {}),
      itemType: params.itemType,
      quantity: params.quantity,
      status: 'ASSIGNED',
      createdAt: params.timestamp,
      updatedAt: params.timestamp,
    };

    return {
      Put: {
        TableName: this.db.getTableName(),
        Item: {
          ...KeyBuilder.delivery(params.deliveryId),
          entityType: 'DELIVERY',
          ...record,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    };
  }

  buildDeliveryStatusUpdateItem(params: {
    deliveryId: string;
    expectedStatuses: string[];
    nextStatus: 'PICKUP_PENDING' | 'EXCEPTION';
    reason?: string;
    timestamp: string;
  }): TransactItem {
    const exprNames: Record<string, string> = { '#status': 'status' };
    const exprValues: Record<string, unknown> = {
      ':nextStatus': params.nextStatus,
      ':now': params.timestamp,
    };

    const conditionParts = params.expectedStatuses.map((s, idx) => {
      const placeholder = `:exp${idx}`;
      exprValues[placeholder] = s;
      return `#status = ${placeholder}`;
    });

    const condition =
      conditionParts.length === 1
        ? `attribute_exists(PK) AND ${conditionParts[0]}`
        : `attribute_exists(PK) AND (${conditionParts.join(' OR ')})`;

    const setParts = ['#status = :nextStatus', 'updatedAt = :now'];
    if (params.reason) {
      setParts.push('failureReason = :reason');
      exprValues[':reason'] = params.reason;
    }

    return {
      Update: {
        TableName: this.db.getTableName(),
        Key: KeyBuilder.delivery(params.deliveryId),
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ConditionExpression: condition,
        ExpressionAttributeNames: exprNames,
        ExpressionAttributeValues: exprValues,
      },
    };
  }

  buildDeliveryPickupUpdateItem(params: {
    deliveryId: string;
    expectedStatus: DeliveryStatus;
    volunteerId: string;
    qrTokenId?: string;
    timestamp: string;
  }): TransactItem {
    const setParts = [
      '#status = :nextStatus',
      'custodyVolunteerId = :volunteerId',
      'pickedUpBy = :volunteerId',
      'pickedUpAt = :now',
      'updatedAt = :now',
    ];
    const exprValues: Record<string, unknown> = {
      ':expectedStatus': params.expectedStatus,
      ':nextStatus': 'IN_TRANSIT',
      ':volunteerId': params.volunteerId,
      ':now': params.timestamp,
    };

    if (params.qrTokenId) {
      setParts.push('scannedQrTokenId = :qrTokenId');
      exprValues[':qrTokenId'] = params.qrTokenId;
    }

    return {
      Update: {
        TableName: this.db.getTableName(),
        Key: KeyBuilder.delivery(params.deliveryId),
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: exprValues,
      },
    };
  }

  buildDeliveryCompletionUpdateItem(params: {
    deliveryId: string;
    nextStatus: 'DELIVERED' | 'PARTIALLY_DELIVERED' | 'EXCEPTION';
    deliveredQuantity: number;
    remainingQuantity: number;
    confirmedBy: string;
    notes?: string;
    timestamp: string;
  }): TransactItem {
    const setParts = [
      '#status = :nextStatus',
      'deliveredQuantity = :deliveredQty',
      'remainingQuantity = :remainingQty',
      'deliveredAt = :now',
      'confirmedBy = :confirmedBy',
      'updatedAt = :now',
    ];
    const exprValues: Record<string, unknown> = {
      ':expectedStatus': 'IN_TRANSIT',
      ':nextStatus': params.nextStatus,
      ':deliveredQty': params.deliveredQuantity,
      ':remainingQty': params.remainingQuantity,
      ':confirmedBy': params.confirmedBy,
      ':now': params.timestamp,
    };

    if (params.notes !== undefined) {
      setParts.push('completionNotes = :notes');
      exprValues[':notes'] = params.notes;
    }

    return {
      Update: {
        TableName: this.db.getTableName(),
        Key: KeyBuilder.delivery(params.deliveryId),
        UpdateExpression: `SET ${setParts.join(', ')}`,
        ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: exprValues,
      },
    };
  }

  buildDeliveryEventPutItem(params: {
    deliveryId: string;
    eventId: string;
    fromStatus: DeliveryStatus;
    toStatus: DeliveryStatus;
    actorId: string;
    notes?: string;
    timestamp: string;
  }): TransactItem {
    return {
      Put: {
        TableName: this.db.getTableName(),
        Item: {
          ...KeyBuilder.deliveryEvent(params.deliveryId, params.timestamp, params.eventId),
          entityType: 'DELIVERY_EVENT',
          eventId: params.eventId,
          deliveryId: params.deliveryId,
          fromStatus: params.fromStatus,
          toStatus: params.toStatus,
          actorId: params.actorId,
          ...(params.notes ? { notes: params.notes } : {}),
          createdAt: params.timestamp,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    };
  }

  async executeTransaction(items: TransactItem[]): Promise<void> {
    await this.db.transactWrite(items);
  }
}
