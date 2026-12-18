import { createHash, randomUUID } from 'node:crypto';
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DynamoRepository, KeyBuilder } from '../../config/dynamodb';
import type { StockMovementType } from '../../types/common.types';
import { decodeCursor, encodeCursor } from '../../utils/pagination';
import { nextTimestamp } from '../../utils/timestamps';
import { ApiError } from '../../utils/ApiError';
import { isOpenForAllocation, statusFromRequestTotals } from '../shelters/request-status';
import type { ShelterRequestRecord } from '../shelters/shelters.types';
import type { Delivery, Reservation } from './dispatch.types';

type Transaction = NonNullable<TransactWriteCommandInput['TransactItems']>;
type Update = NonNullable<Transaction[number]['Update']>;
type Key = { PK: string; SK: string };
export const EXPIRY_PARTITION = 'RESERVATION#DUE';

export const dispatchKeys = {
  volunteerLock: (id: string) => ({ PK: KeyBuilder.volunteer(id).PK, SK: 'ACTIVE_DELIVERY' }),
  operatorTask: (userId: string, deliveryId: string) => ({ PK: KeyBuilder.user(userId).PK, SK: `RECEIPT#${deliveryId}` }),
  replay: (actorId: string, operation: string, key: string) => ({
    PK: KeyBuilder.user(actorId).PK,
    SK: `IDEMPOTENCY#${operation}#${createHash('sha256').update(key).digest('hex')}`,
  }),
};

export function isDispatchConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) return false;
  if (error.name === 'ConditionalCheckFailedException' || error.name === 'TransactionConflictException') return true;
  if (error.name !== 'TransactionCanceledException') return false;
  const reasons = (error as { CancellationReasons?: Array<{ Code?: string }> }).CancellationReasons;
  return !reasons || reasons.some(({ Code }) => Code === 'ConditionalCheckFailed' || Code === 'TransactionConflict');
}

export class DispatchRepository {
  private readonly table: string;

  constructor(readonly db = new DynamoRepository()) {
    this.table = db.getTableName();
  }

  get<T extends object>(key: Key): Promise<T | null> {
    return this.db.getItem<Record<string, unknown>>(key, { ConsistentRead: true }) as Promise<T | null>;
  }

  async entity<T extends object>(key: Key): Promise<T | null> {
    const item = await this.db.getItem<T & Record<string, unknown>>(key, { ConsistentRead: true });
    if (!item) return null;
    const { PK, SK, entityType, GSI1PK, GSI1SK, ...fields } = item;
    return fields as unknown as T;
  }

  put(key: Key, fields: object, condition = 'attribute_not_exists(PK)', values?: Record<string, unknown>) {
    return { Put: {
      TableName: this.table, Item: { ...key, ...fields }, ConditionExpression: condition,
      ...(values && { ExpressionAttributeValues: values }),
    } };
  }

  check(key: Key, condition: string, values: Record<string, unknown>, names?: Record<string, string>) {
    return { ConditionCheck: {
      TableName: this.table, Key: key, ConditionExpression: condition,
      ExpressionAttributeValues: values, ...(names && { ExpressionAttributeNames: names }),
    } };
  }

  update(key: Key, options: Omit<Update, 'TableName' | 'Key'>) {
    return { Update: { TableName: this.table, Key: key, ...options } };
  }

  releaseLock(volunteerId: string, deliveryId: string) {
    return { Delete: {
      TableName: this.table, Key: dispatchKeys.volunteerLock(volunteerId),
      ConditionExpression: 'deliveryId = :id', ExpressionAttributeValues: { ':id': deliveryId },
    } };
  }

  removeOperatorTask(userId: string, deliveryId: string) {
    return { Delete: { TableName: this.table, Key: dispatchKeys.operatorTask(userId, deliveryId) } };
  }

  reservation(record: Reservation, prior?: Reservation, expiryCheck?: 'live' | 'due', now?: string) {
    const unpicked = record.status === 'ACTIVE' || record.status === 'CONFIRMED';
    return this.put(KeyBuilder.reservation(record.reservationId), {
      entityType: 'RESERVATION',
      ...record,
      ...(unpicked && { GSI1PK: EXPIRY_PARTITION, GSI1SK: `${record.expiresAt}#${record.reservationId}` }),
    }, prior ? `updatedAt = :previous${expiryCheck === 'live' ? ' AND expiresAt > :now' : expiryCheck === 'due' ? ' AND expiresAt <= :now' : ''}` : undefined,
    prior ? { ':previous': prior.updatedAt, ...(expiryCheck && { ':now': now }) } : undefined);
  }

  delivery(record: Delivery, prior?: Delivery) {
    return this.put(KeyBuilder.delivery(record.deliveryId), {
      entityType: 'DELIVERY', ...record,
    }, prior ? 'updatedAt = :previous' : undefined, prior ? { ':previous': prior.updatedAt } : undefined);
  }

  request(request: ShelterRequestRecord, itemType: Reservation['itemType'], allocated: number, fulfilled: number, now: string) {
    const items = request.items.map((item) => {
      if (item.itemType !== itemType) return item;
      const allocatedQuantity = item.allocatedQuantity + allocated;
      const fulfilledQuantity = item.fulfilledQuantity + fulfilled;
      const outstandingQuantity = item.requestedQuantity - allocatedQuantity - fulfilledQuantity;
      if (Math.min(allocatedQuantity, fulfilledQuantity, outstandingQuantity) < 0) {
        throw ApiError.conflict('Request quantities changed. Refresh and try again.', 'STATE_CONFLICT');
      }
      return { ...item, allocatedQuantity, fulfilledQuantity, outstandingQuantity };
    });
    const status = statusFromRequestTotals(items, request.status);
    const open = isOpenForAllocation(status);
    return this.update(KeyBuilder.shelterRequest(request.shelterId, request.requestId), {
      ConditionExpression: 'updatedAt = :old AND #status = :oldStatus',
      UpdateExpression: 'SET #items = :items, #status = :status, updatedAt = :now' +
        (open ? ', GSI1PK = :index, GSI1SK = :sort' : ' REMOVE GSI1PK, GSI1SK'),
      ExpressionAttributeNames: { '#status': 'status', '#items': 'items' },
      ExpressionAttributeValues: {
        ':old': request.updatedAt, ':oldStatus': request.status, ':items': items, ':status': status,
        ':now': nextTimestamp(request.updatedAt, now),
        ...(open && { ':index': 'REQUEST#OPEN', ':sort': `${request.urgency}#${request.createdAt}#${request.requestId}` }),
      },
    });
  }

  movement(reservation: Reservation, movementType: StockMovementType, quantity: number, actorId: string, reason: string, now: string, delivery?: Delivery) {
    const movementId = randomUUID();
    return this.put(KeyBuilder.stockMovement(reservation.centerId, now, movementId), {
      entityType: 'STOCK_MOVEMENT', movementId, movementType, quantity, actorId, reason, createdAt: now,
      centerId: reservation.centerId, itemType: reservation.itemType, sourceId: reservation.reservationId,
      ...(delivery?.lastReceipt && { receipt: delivery.lastReceipt }),
    });
  }

  bundleStatus(bundleId: string, from: string, to: string, reservation: Reservation, now: string) {
    const pickingUp = to === 'PICKED_UP';
    const reserving = to === 'RESERVED';
    const owned = from !== 'AVAILABLE';
    return this.update(KeyBuilder.bundle(bundleId), {
      ConditionExpression: '#status = :from AND centerId = :center AND itemType = :item AND quantity = :qty' +
        (owned ? ' AND reservationId = :reservation' : ''),
      UpdateExpression: 'SET #status = :to, updatedAt = :now' +
        (reserving ? ', reservationId = :reservation' : '') +
        (pickingUp ? ', custodianVolunteerId = :volunteer' : '') +
        (to === 'AVAILABLE' ? ' REMOVE reservationId, custodianVolunteerId' : to === 'DELIVERED' ? ' REMOVE custodianVolunteerId' : ''),
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':from': from, ':to': to, ':now': now, ':center': reservation.centerId, ':item': reservation.itemType,
        ':qty': reservation.quantity,
        ...((reserving || owned) && { ':reservation': reservation.reservationId }),
        ...(pickingUp && { ':volunteer': reservation.volunteerId }),
      },
    });
  }

  stock(reservation: Reservation, from: 'available' | 'reserved' | 'pickedUp', to: 'reserved' | 'available' | 'pickedUp' | 'delivered', now: string, quantity: number, packing?: { previous?: number; next: number }) {
    const condition = packing && from === 'available'
      ? packing.previous === undefined ? ' AND attribute_not_exists(bundledQuantity)' : ' AND bundledQuantity = :packed'
      : '';
    const packingUpdate = packing
      ? from === 'available' ? ', bundledQuantity = :next' : ', bundledQuantity = if_not_exists(bundledQuantity, :zero) + :q'
      : '';
    return this.update(KeyBuilder.centreStock(reservation.centerId, reservation.itemType), {
      ConditionExpression: '#from >= :minimum' + condition,
      UpdateExpression: 'SET #from = #from - :q, #to = #to + :q, updatedAt = :now' + packingUpdate,
      ExpressionAttributeNames: { '#from': from, '#to': to },
      ExpressionAttributeValues: {
        ':q': quantity, ':now': now, ':minimum': quantity + (from === 'available' ? packing?.next ?? 0 : 0),
        ...(packing && from === 'available' && { ':next': packing.next }),
        ...(packing?.previous !== undefined && from === 'available' && { ':packed': packing.previous }),
        ...(packing && from !== 'available' && { ':zero': 0 }),
      },
    });
  }

  async listTaskPointers(pk: string, prefix: string, limit: number, cursor?: string) {
    const key = decodeCursor<Key>(cursor);
    if (key && (key.PK !== pk || typeof key.SK !== 'string' || !key.SK.startsWith(prefix))) {
      throw ApiError.badRequest('Invalid task cursor');
    }
    const page = await this.db.queryItems<{ deliveryId: string }>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': pk, ':prefix': prefix },
      ConsistentRead: true, Limit: limit, ExclusiveStartKey: key,
    });
    return { ids: page.items.map(({ deliveryId }) => deliveryId), nextCursor: encodeCursor(page.lastEvaluatedKey) };
  }

  transact(items: Transaction) {
    return this.db.transactWrite(items);
  }
}
