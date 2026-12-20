import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DYNAMODB_INDEXES, DynamoRepository, KeyBuilder } from '../../config/dynamodb';
import type { ItemType, ReservationStatus } from '../../types/common.types';
import type { IdempotencyRecord, ReservationRecord } from './reservation.types';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

function mapReservation(item: Record<string, unknown>): ReservationRecord {
  return {
    reservationId: String(item.reservationId ?? ''),
    deliveryId: String(item.deliveryId ?? ''),
    centerId: String(item.centerId ?? ''),
    shelterId: String(item.shelterId ?? ''),
    requestId: String(item.requestId ?? ''),
    volunteerId: String(item.volunteerId ?? ''),
    ...(typeof item.bundleId === 'string' ? { bundleId: item.bundleId } : {}),
    itemType: item.itemType as ItemType,
    quantity: Number(item.quantity ?? 0),
    status: item.status as ReservationStatus,
    createdBy: String(item.createdBy ?? ''),
    createdAt: String(item.createdAt ?? ''),
    updatedAt: String(item.updatedAt ?? ''),
    expiresAt: String(item.expiresAt ?? ''),
    ttl: Number(item.ttl ?? 0),
    ...(typeof item.confirmedAt === 'string' ? { confirmedAt: item.confirmedAt } : {}),
    ...(typeof item.confirmedBy === 'string' ? { confirmedBy: item.confirmedBy } : {}),
    ...(typeof item.cancelledAt === 'string' ? { cancelledAt: item.cancelledAt } : {}),
    ...(typeof item.cancelledBy === 'string' ? { cancelledBy: item.cancelledBy } : {}),
    ...(typeof item.cancellationReason === 'string'
      ? { cancellationReason: item.cancellationReason }
      : {}),
    ...(typeof item.expiredAt === 'string' ? { expiredAt: item.expiredAt } : {}),
    ...(typeof item.pickedUpAt === 'string' ? { pickedUpAt: item.pickedUpAt } : {}),
    ...(typeof item.completedAt === 'string' ? { completedAt: item.completedAt } : {}),
  };
}

export class ReservationRepository {
  private readonly db: DynamoRepository;

  constructor(db = new DynamoRepository()) {
    this.db = db;
  }

  getTableName(): string {
    return this.db.getTableName();
  }

  async getReservationById(reservationId: string): Promise<ReservationRecord | null> {
    const item = await this.db.getItem<Record<string, unknown>>(
      KeyBuilder.reservation(reservationId),
    );
    return item ? mapReservation(item) : null;
  }

  async getIdempotencyRecord(
    actorId: string,
    operation: string,
    key: string,
  ): Promise<IdempotencyRecord | null> {
    const item = await this.db.getItem<Record<string, unknown>>(
      KeyBuilder.idempotency(actorId, operation, key),
    );
    if (!item) {
      return null;
    }
    return {
      actorId: String(item.actorId ?? actorId),
      operation: String(item.operation ?? operation),
      key: String(item.key ?? key),
      requestFingerprint: String(item.requestFingerprint ?? ''),
      status: (item.status as 'IN_PROGRESS' | 'COMPLETED') ?? 'COMPLETED',
      reservationId: String(item.reservationId ?? ''),
      responseBody: (item.responseBody as Record<string, unknown>) ?? {},
      createdAt: String(item.createdAt ?? ''),
      ttl: Number(item.ttl ?? 0),
    };
  }

  async listDueActiveReservations(nowIso: string, limit = 50): Promise<ReservationRecord[]> {
    const result = await this.db.queryItems<Record<string, unknown>>({
      IndexName: DYNAMODB_INDEXES.GSI1.name,
      KeyConditionExpression: 'GSI1PK = :pk AND GSI1SK <= :cutoff',
      ExpressionAttributeValues: {
        ':pk': 'RESERVATION#ACTIVE',
        ':cutoff': `${nowIso}#\uffff`,
      },
      ScanIndexForward: true,
      Limit: limit,
    });
    return result.items.map(mapReservation);
  }

  buildCreateReservationPutItem(reservation: ReservationRecord): TransactItem {
    return {
      Put: {
        TableName: this.db.getTableName(),
        Item: {
          ...KeyBuilder.reservation(reservation.reservationId),
          entityType: 'RESERVATION',
          GSI1PK: 'RESERVATION#ACTIVE',
          GSI1SK: `${reservation.expiresAt}#${reservation.reservationId}`,
          ...reservation,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    };
  }

  buildIdempotencyPutItem(record: IdempotencyRecord): TransactItem {
    return {
      Put: {
        TableName: this.db.getTableName(),
        Item: {
          ...KeyBuilder.idempotency(record.actorId, record.operation, record.key),
          entityType: 'IDEMPOTENCY_RECORD',
          ...record,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    };
  }

  buildReservationEventPutItem(params: {
    reservationId: string;
    eventId: string;
    fromStatus: ReservationStatus | null;
    toStatus: ReservationStatus;
    actorId: string;
    reason?: string;
    timestamp: string;
  }): TransactItem {
    return {
      Put: {
        TableName: this.db.getTableName(),
        Item: {
          ...KeyBuilder.reservationEvent(
            params.reservationId,
            params.timestamp,
            params.eventId,
          ),
          entityType: 'RESERVATION_EVENT',
          eventId: params.eventId,
          reservationId: params.reservationId,
          fromStatus: params.fromStatus,
          toStatus: params.toStatus,
          actorId: params.actorId,
          ...(params.reason ? { reason: params.reason } : {}),
          createdAt: params.timestamp,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    };
  }

  buildReservationStatusUpdateItem(params: {
    reservationId: string;
    expectedStatus: ReservationStatus;
    nextStatus: ReservationStatus;
    actorId: string;
    timestamp: string;
    reason?: string;
    removeActiveIndex?: boolean;
  }): TransactItem {
    const setParts = ['#status = :nextStatus', 'updatedAt = :now'];
    const exprValues: Record<string, unknown> = {
      ':expectedStatus': params.expectedStatus,
      ':nextStatus': params.nextStatus,
      ':now': params.timestamp,
    };

    if (params.nextStatus === 'CONFIRMED') {
      setParts.push('confirmedAt = :now', 'confirmedBy = :actorId');
      exprValues[':actorId'] = params.actorId;
    } else if (params.nextStatus === 'CANCELLED') {
      setParts.push('cancelledAt = :now', 'cancelledBy = :actorId');
      exprValues[':actorId'] = params.actorId;
      if (params.reason) {
        setParts.push('cancellationReason = :reason');
        exprValues[':reason'] = params.reason;
      }
    } else if (params.nextStatus === 'EXPIRED') {
      setParts.push('expiredAt = :now');
    } else if (params.nextStatus === 'PICKED_UP') {
      setParts.push('pickedUpAt = :now');
    } else if (params.nextStatus === 'COMPLETED') {
      setParts.push('completedAt = :now');
    }

    const updateExpression = params.removeActiveIndex
      ? `SET ${setParts.join(', ')} REMOVE GSI1PK, GSI1SK`
      : `SET ${setParts.join(', ')}`;

    return {
      Update: {
        TableName: this.db.getTableName(),
        Key: KeyBuilder.reservation(params.reservationId),
        UpdateExpression: updateExpression,
        ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: exprValues,
      },
    };
  }

  async executeTransaction(items: TransactItem[], clientRequestToken?: string): Promise<void> {
    await this.db.transactWrite(items, clientRequestToken);
  }
}
