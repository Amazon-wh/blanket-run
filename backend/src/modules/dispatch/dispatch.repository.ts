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

export type Transaction = NonNullable<TransactWriteCommandInput['TransactItems']>;
type Update = NonNullable<Transaction[number]['Update']>;
type Key = { PK: string; SK: string };
export const EXPIRY_PARTITION = 'RESERVATION#DUE';

export const dispatchKeys = {
  allocation: (requestId: string, deliveryId: string) => ({
    PK: KeyBuilder.requestLookup(requestId).PK, SK: `ALLOCATION#${deliveryId}`,
  }),
  allocationHistory: (requestId: string, allocatedAt: string, deliveryId: string) => ({
    PK: KeyBuilder.requestLookup(requestId).PK,
    SK: `ALLOCATION_HISTORY#${allocatedAt}#${deliveryId}`,
  }),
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

  delete(key: Key) {
    return { Delete: { TableName: this.table, Key: key } };
  }

  audit(requestId: string, actorId: string, action: string, reason: string, now: string, details: object) {
    return this.put({ PK: KeyBuilder.requestLookup(requestId).PK, SK: `AUDIT#${now}#${randomUUID()}` }, {
      entityType: 'DISPATCH_AUDIT', actorId, action, reason, createdAt: now, ...details,
    });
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
      ...(['ASSIGNED', 'PICKUP_PENDING', 'IN_TRANSIT'].includes(record.status) && {
        GSI1PK: 'DELIVERY#ACTIVE', GSI1SK: `${record.createdAt}#${record.deliveryId}`,
      }),
    }, prior ? 'updatedAt = :previous' : undefined, prior ? { ':previous': prior.updatedAt } : undefined);
  }

  request(request: ShelterRequestRecord, itemType: Reservation['itemType'], allocated: number, fulfilled: number, now: string) {
    const items = request.items.map((item) => {
      if (item.itemType !== itemType) return item;
      const allocatedQuantity = item.allocatedQuantity + allocated;
      const fulfilledQuantity = item.fulfilledQuantity + fulfilled;
      if (allocatedQuantity < 0 || fulfilledQuantity < 0 || (allocated > 0 && item.outstandingQuantity < allocated)) {
        throw ApiError.conflict('Request quantities changed. Refresh and try again.', 'STATE_CONFLICT');
      }
      return { ...item, allocatedQuantity, fulfilledQuantity,
        outstandingQuantity: request.status === 'CANCELLED' ? 0 : Math.max(0, item.requestedQuantity - allocatedQuantity - fulfilledQuantity) };
    });
    return this.writeRequest(request, { ...request, items }, now);
  }

  writeRequest(previous: ShelterRequestRecord, next: ShelterRequestRecord, now: string) {
    const status = statusFromRequestTotals(next.items, next.status);
    const open = isOpenForAllocation(status);
    const record = { ...next, status, itemTypes: next.items.map(({ itemType }) => itemType), updatedAt: nextTimestamp(previous.updatedAt, now) };
    const key = KeyBuilder.shelterRequest(record.shelterId, record.requestId);
    return this.put(key, {
      entityType: 'SHELTER_REQUEST', ...record,
      ...(open && { GSI1PK: 'REQUEST#OPEN', GSI1SK: `${record.urgency}#${record.createdAt}#${record.requestId}` }),
    }, 'updatedAt = :previous', { ':previous': previous.updatedAt });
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
    if (items.length > 100) {
      throw ApiError.conflict('This change exceeds the atomic write limit. Release some unpicked reservations before retrying.', 'STATE_CONFLICT');
    }
    return this.db.transactWrite(items);
  }
}
