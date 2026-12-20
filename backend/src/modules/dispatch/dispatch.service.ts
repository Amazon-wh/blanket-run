import { randomUUID } from 'node:crypto';
import { KeyBuilder } from '../../config/dynamodb';
import type { AuthenticatedUser } from '../../types/common.types';
import { nextTimestamp } from '../../utils/timestamps';
import { ApiError } from '../../utils/ApiError';
import { haversineDistanceKm } from '../../utils/geo';
import { generateOpaqueQrTokenId } from '../bundles/bundles.service';
import type { BundleRecord, QrTokenPointerRecord } from '../bundles/bundles.types';
import type { CentreProfile, CentreStockItem } from '../inventory/inventory.types';
import { isOpenForAllocation } from '../shelters/request-status';
import type { ShelterProfile, ShelterRequestRecord } from '../shelters/shelters.types';
import type { VolunteerProfile } from '../volunteers/volunteers.types';
import { DispatchRepository, dispatchKeys, EXPIRY_PARTITION, isDispatchConflict, type Transaction } from './dispatch.repository';
import { emitRealtime, resourceRooms } from '../realtime/realtime.events';
import { DEFAULT_RADIUS_KM, PICKUP_WINDOW_MS, deliveryStop, type ClaimInput, type Delivery, type ReceiptInput, type Reservation } from './dispatch.types';

export const stateConflict = (message: string) => ApiError.conflict(message, 'STATE_CONFLICT');
const noStock = () => ApiError.conflict('The requested stock is no longer available.', 'INSUFFICIENT_INVENTORY');
const duplicateScan = () => ApiError.conflict('Pickup has already been recorded.', 'ALREADY_SCANNED');

export async function retryConflict<T>(operation: () => Promise<T>, message: string): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isDispatchConflict(error)) throw error;
      if (attempt >= 4) throw stateConflict(message);
      await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
}

export class DispatchService {
  constructor(readonly repo = new DispatchRepository(), private readonly clock = () => new Date()) {}

  async request(requestId: string) {
    const pointer = await this.repo.get<{ shelterId: string }>(KeyBuilder.requestLookup(requestId));
    const request = pointer && await this.repo.entity<ShelterRequestRecord>(KeyBuilder.shelterRequest(pointer.shelterId, requestId));
    if (!request) throw ApiError.notFound('Shelter request not found.');
    return request;
  }

  async reservation(id: string): Promise<Reservation> {
    const item = await this.repo.entity<Reservation>(KeyBuilder.reservation(id));
    if (!item) throw ApiError.notFound('Reservation not found.');
    return item;
  }

  async delivery(id: string): Promise<Delivery> {
    const item = await this.repo.entity<Delivery>(KeyBuilder.delivery(id));
    if (!item) throw ApiError.notFound('Delivery not found.');
    return item;
  }

  async deliveryRoute(delivery: Delivery) {
    const [centre, shelter] = await Promise.all([
      this.repo.get<CentreProfile>(KeyBuilder.centre(delivery.centerId)),
      this.repo.get<ShelterProfile>(KeyBuilder.shelter(delivery.shelterId)),
    ]);
    return { pickupStop: deliveryStop(centre), dropoffStop: deliveryStop(shelter) };
  }

  async replay<T>(key: ReturnType<typeof dispatchKeys.replay>, fingerprint: string): Promise<T | undefined> {
    const previous = await this.repo.get<{ fingerprint: string; result: T }>(key);
    if (previous && previous.fingerprint !== fingerprint) {
      throw stateConflict('This idempotency key was already used for different input.');
    }
    return previous?.result;
  }

  private assertVolunteer(user: AuthenticatedUser, volunteerId: string) {
    if (user.role !== 'VOLUNTEER' || user.userId !== volunteerId) throw ApiError.forbidden();
  }

  private assertReservationAccess(user: AuthenticatedUser, reservation: Reservation) {
    if (user.role !== 'ADMIN') this.assertVolunteer(user, reservation.volunteerId);
  }

  private ensurePickupWindow(reservation: Reservation, now: string) {
    if (reservation.expiresAt <= now) throw stateConflict('The pickup deadline has passed.');
  }

  async claim(user: AuthenticatedUser, input: ClaimInput, idempotencyKey: string): Promise<Reservation> {
    const volunteerId = user.role === 'ADMIN' ? input.volunteerId : user.userId;
    if (!volunteerId) throw ApiError.validationError('Select a volunteer to assign.');
    if (user.role !== 'ADMIN' && input.volunteerId !== undefined) throw ApiError.forbidden();
    const key = dispatchKeys.replay(user.userId, 'claim', idempotencyKey);
    const fingerprint = JSON.stringify([input.centerId, input.requestId, input.itemType, input.quantity, input.bundleId, volunteerId]);

    for (let attempt = 0; ; attempt += 1) {
      const replay = await this.replay<Reservation>(key, fingerprint);
      if (replay) return replay;
      const request = await this.request(input.requestId);
      try {
        const now = this.clock().toISOString();
        const { record, writes } = await this.prepareClaim(user, input, volunteerId, request, now);
        await this.repo.transact([
          ...writes,
          this.repo.request(request, record.itemType, record.quantity, 0, now),
          this.repo.put(key, { fingerprint, result: record }),
        ]);
        await Promise.all([
          emitRealtime('request.updated', resourceRooms({
            centerId: record.centerId, shelterId: record.shelterId, volunteerId: record.volunteerId,
          }), { requestId: record.requestId, shelterId: record.shelterId }),
          emitRealtime('delivery.assigned', resourceRooms({
            centerId: record.centerId, shelterId: record.shelterId, volunteerId: record.volunteerId,
          }), {
            deliveryId: record.deliveryId, requestId: record.requestId, centerId: record.centerId,
            shelterId: record.shelterId, volunteerId: record.volunteerId, status: 'ASSIGNED',
          }),
          emitRealtime('inventory.updated', resourceRooms({ centerId: record.centerId }), {
            centerId: record.centerId, itemType: record.itemType,
          }),
        ]);
        return record;
      } catch (error) {
        const winner = await this.replay<Reservation>(key, fingerprint);
        if (winner) return winner;
        if (!isDispatchConflict(error)) throw error;
        if (attempt >= 4) throw stateConflict('The pickup changed concurrently. Refresh and try again.');
        await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
  }

  async prepareClaim(user: AuthenticatedUser, input: ClaimInput, volunteerId: string, request: ShelterRequestRecord, now: string): Promise<{ record: Reservation; writes: Transaction }> {
    const [centre, volunteer, stock, existingLock, bundle] = await Promise.all([
      this.repo.get<CentreProfile>(KeyBuilder.centre(input.centerId)),
      this.repo.get<VolunteerProfile>(KeyBuilder.volunteer(volunteerId)),
      this.repo.get<CentreStockItem>(KeyBuilder.centreStock(input.centerId, input.itemType)),
      this.repo.get(dispatchKeys.volunteerLock(volunteerId)),
      input.bundleId ? this.repo.get<BundleRecord>(KeyBuilder.bundle(input.bundleId)) : null,
    ]);
    const packed = stock?.bundledQuantity ?? 0;
    if (!stock || stock.available < input.quantity || (!input.bundleId && stock.available - packed < input.quantity)) throw noStock();
    if (input.bundleId && (!bundle || bundle.status !== 'AVAILABLE' || bundle.centerId !== input.centerId ||
      bundle.itemType !== input.itemType || bundle.quantity !== input.quantity || packed < input.quantity)) throw noStock();

    const shelter = await this.repo.get<ShelterProfile>(KeyBuilder.shelter(request.shelterId));
    const line = request.items.find((item) => item.itemType === input.itemType);
    if (!shelter || shelter.status !== 'ACTIVE' || !line || !isOpenForAllocation(request.status) || line.outstandingQuantity < input.quantity) {
      throw stateConflict('The shelter request no longer needs this quantity.');
    }
    if (!centre || centre.status !== 'ACTIVE') throw stateConflict('The collection centre is inactive.');
    if (!volunteer || volunteer.availability !== 'AVAILABLE' || !volunteer.geohash ||
      volunteer.carryingCapacity < input.quantity || existingLock) {
      throw stateConflict('The volunteer is unavailable or lacks capacity for this pickup.');
    }
    if (haversineDistanceKm(volunteer, centre) > DEFAULT_RADIUS_KM || haversineDistanceKm(centre, shelter) > DEFAULT_RADIUS_KM) {
      throw stateConflict('This pickup or delivery is outside the service radius.');
    }

    const reservationId = randomUUID();
    const id = randomUUID();
    const record: Reservation = {
      reservationId, deliveryId: id, centerId: input.centerId, requestId: request.requestId,
      itemType: input.itemType, quantity: input.quantity, shelterId: shelter.shelterId, volunteerId,
      bundleId: bundle?.bundleId ?? randomUUID(), status: 'ACTIVE', createdAt: now, updatedAt: now,
      expiresAt: new Date(Date.parse(now) + PICKUP_WINDOW_MS).toISOString(),
    };
    const delivery: Delivery = { ...record, status: 'ASSIGNED', deliveredQuantity: 0, remainingQuantity: record.quantity };
    const qrTokenId = generateOpaqueQrTokenId();
    const bundleWrites = bundle ? [this.repo.bundleStatus(bundle.bundleId, 'AVAILABLE', 'RESERVED', record, now)] : [
      this.repo.put(KeyBuilder.bundle(record.bundleId), {
        entityType: 'BUNDLE', bundleId: record.bundleId, centerId: record.centerId, itemType: record.itemType,
        quantity: record.quantity, status: 'RESERVED', qrTokenId, reservationId, createdBy: user.userId,
        createdAt: now, updatedAt: now, GSI1PK: `CENTER#${record.centerId}#BUNDLES`,
        GSI1SK: `BUNDLE#${now}#${record.bundleId}`,
      }),
      this.repo.put(KeyBuilder.qrToken(qrTokenId), {
        entityType: 'BUNDLE_QR_TOKEN', qrTokenId, bundleId: record.bundleId, centerId: record.centerId, createdAt: now,
      }),
    ];

    return { record, writes: [
      this.repo.check(KeyBuilder.centre(centre.centerId), '#status = :active AND latitude = :lat AND longitude = :lon',
        { ':active': 'ACTIVE', ':lat': centre.latitude, ':lon': centre.longitude }, { '#status': 'status' }),
      this.repo.check(KeyBuilder.shelter(shelter.shelterId), '#status = :active AND latitude = :lat AND longitude = :lon',
        { ':active': 'ACTIVE', ':lat': shelter.latitude, ':lon': shelter.longitude }, { '#status': 'status' }),
      this.repo.check(KeyBuilder.volunteer(volunteerId),
        'availability = :available AND carryingCapacity >= :q AND latitude = :lat AND longitude = :lon', {
          ':available': 'AVAILABLE', ':q': input.quantity, ':lat': volunteer.latitude, ':lon': volunteer.longitude,
        }),
      this.repo.stock(record, 'available', 'reserved', now, record.quantity, {
        previous: stock.bundledQuantity, next: packed - (bundle ? bundle.quantity : 0),
      }),
      this.repo.reservation(record),
      this.repo.delivery(delivery),
      this.repo.put(dispatchKeys.allocation(request.requestId, id), { deliveryId: id, createdAt: now }),
      this.repo.put(dispatchKeys.allocationHistory(request.requestId, now, id), {
        deliveryId: id, createdAt: now,
      }),
      this.repo.put(dispatchKeys.volunteerLock(volunteerId), { deliveryId: id }),
      this.repo.put(KeyBuilder.volunteerTask(volunteerId, id), { deliveryId: id }),
      this.repo.movement(record, 'RESERVED', record.quantity, user.userId, 'Reservation created', now),
      ...bundleWrites,
    ] };
  }

  async confirm(user: AuthenticatedUser, id: string) {
    return retryConflict(async () => {
      const record = await this.reservation(id);
      this.assertReservationAccess(user, record);
      const now = this.clock().toISOString();
      if (record.status === 'CONFIRMED') return record;
      this.ensurePickupWindow(record, now);
      if (record.status !== 'ACTIVE') throw stateConflict('This reservation cannot be accepted.');
      const delivery = await this.delivery(record.deliveryId);
      const next: Reservation = { ...record, status: 'CONFIRMED', updatedAt: nextTimestamp(record.updatedAt, now) };
      await this.repo.transact([
        this.repo.reservation(next, record, 'live', now),
        this.repo.delivery({ ...delivery, status: 'PICKUP_PENDING', updatedAt: nextTimestamp(delivery.updatedAt, now) }, delivery),
      ]);
      await emitRealtime('delivery.status', resourceRooms({
        centerId: record.centerId, shelterId: record.shelterId, volunteerId: record.volunteerId,
      }), { deliveryId: record.deliveryId, status: 'PICKUP_PENDING' });
      return next;
    }, 'The reservation changed concurrently.');
  }

  async release(id: string, user?: AuthenticatedUser): Promise<Reservation> {
    const status = user ? 'CANCELLED' : 'EXPIRED';
    for (let attempt = 0; ; attempt += 1) {
      const record = await this.reservation(id);
      if (user) this.assertReservationAccess(user, record);
      if (record.status === status) return record;
      if (record.status !== 'ACTIVE' && record.status !== 'CONFIRMED') {
        if (!user) return record;
        throw stateConflict('Only unpicked reservations can be cancelled.');
      }
      const [delivery, request] = await Promise.all([this.delivery(record.deliveryId), this.request(record.requestId)]);
      const now = this.clock().toISOString();
      if (!user && record.expiresAt > now) return record;
      const next: Reservation = { ...record, status, updatedAt: nextTimestamp(record.updatedAt, now) };
      try {
        await this.repo.transact([
          this.repo.reservation(next, record, user ? undefined : 'due', now),
          this.repo.delivery({ ...delivery, status, remainingQuantity: 0, updatedAt: nextTimestamp(delivery.updatedAt, now) }, delivery),
          this.repo.request(request, record.itemType, -record.quantity, 0, now),
          this.repo.stock(record, 'reserved', 'available', now, record.quantity, { next: 0 }),
          this.repo.bundleStatus(record.bundleId, 'RESERVED', 'AVAILABLE', record, now),
          this.repo.releaseLock(record.volunteerId, record.deliveryId),
          this.repo.delete(dispatchKeys.allocation(record.requestId, record.deliveryId)),
          this.repo.movement(record, 'RETURNED', record.quantity, user?.userId ?? 'reservation-expiry', status, now),
        ]);
        await Promise.all([
          emitRealtime('delivery.status', resourceRooms({
            centerId: record.centerId, shelterId: record.shelterId, volunteerId: record.volunteerId,
          }), { deliveryId: record.deliveryId, requestId: record.requestId, status }),
          emitRealtime('request.updated', resourceRooms({ shelterId: record.shelterId }), {
            requestId: record.requestId, shelterId: record.shelterId,
          }),
          emitRealtime('inventory.updated', resourceRooms({ centerId: record.centerId }), {
            centerId: record.centerId, itemType: record.itemType,
          }),
        ]);
        return next;
      } catch (error) {
        if (!isDispatchConflict(error)) throw error;
        if (attempt >= 4) {
          if (!user) throw error;
          throw stateConflict('The reservation changed concurrently. Refresh and try again.');
        }
        await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
  }

  async pickup(user: AuthenticatedUser, id: string, token: string) {
    return retryConflict(async () => {
      const delivery = await this.delivery(id);
      this.assertVolunteer(user, delivery.volunteerId);
      const pointer = await this.repo.get<QrTokenPointerRecord>(KeyBuilder.qrToken(token));
      if (!pointer || pointer.bundleId !== delivery.bundleId || pointer.centerId !== delivery.centerId) {
        throw stateConflict('The QR code does not belong to this delivery.');
      }
      const record = await this.reservation(delivery.reservationId);
      if (record.status === 'PICKED_UP' || record.status === 'COMPLETED') throw duplicateScan();
      const now = this.clock().toISOString();
      this.ensurePickupWindow(record, now);
      if (record.status !== 'CONFIRMED' || delivery.status !== 'PICKUP_PENDING') {
        throw stateConflict('Accept the reservation before scanning its pickup QR code.');
      }
      const next: Delivery = { ...delivery, status: 'IN_TRANSIT', pickedUpAt: now, updatedAt: nextTimestamp(delivery.updatedAt, now) };
      await this.repo.transact([
        this.repo.reservation({ ...record, status: 'PICKED_UP', updatedAt: nextTimestamp(record.updatedAt, now) }, record, 'live', now),
        this.repo.delivery(next, delivery),
        this.repo.stock(record, 'reserved', 'pickedUp', now, record.quantity),
        this.repo.bundleStatus(record.bundleId, 'RESERVED', 'PICKED_UP', record, now),
        this.repo.movement(record, 'PICKED_UP', record.quantity, user.userId, 'QR pickup verified', now),
      ]);
      await Promise.all([
        emitRealtime('delivery.status', resourceRooms({
          centerId: record.centerId, shelterId: record.shelterId, volunteerId: record.volunteerId,
        }), { deliveryId: record.deliveryId, status: 'IN_TRANSIT' }),
        emitRealtime('inventory.updated', resourceRooms({ centerId: record.centerId }), {
          centerId: record.centerId, itemType: record.itemType,
        }),
      ]);
      return next;
    }, 'The pickup changed concurrently. Refresh the task.');
  }

  async complete(user: AuthenticatedUser, id: string, input: ReceiptInput, idempotencyKey: string) {
    return retryConflict(
      () => this.recordReceipt(user, id, input, idempotencyKey),
      'The receipt changed concurrently. Refresh and try again.',
    );
  }

  private async recordReceipt(user: AuthenticatedUser, id: string, input: ReceiptInput, idempotencyKey: string) {
    const delivery = await this.delivery(id);
    const shelter = await this.repo.get<ShelterProfile>(KeyBuilder.shelter(delivery.shelterId));
    const reporting = user.role === 'VOLUNTEER';
    if (reporting) this.assertVolunteer(user, delivery.volunteerId);
    else if (user.role !== 'SHELTER_OPERATOR' || shelter?.operatorUserId !== user.userId) throw ApiError.forbidden();
    if (!shelter) throw ApiError.notFound('Shelter not found.');
    const key = dispatchKeys.replay(user.userId, `receipt#${id}`, idempotencyKey);
    const fingerprint = JSON.stringify([reporting, input.deliveredQuantity, input.receiptId, input.notes]);
    const replay = await this.replay<Delivery>(key, fingerprint);
    if (replay) return replay;

    if (delivery.status !== 'IN_TRANSIT') throw stateConflict('This delivery is not awaiting a receipt.');
    const now = this.clock().toISOString();
    const updatedAt = nextTimestamp(delivery.updatedAt, now);
    const { deliveredQuantity: quantity } = input;
    const pending = delivery.pendingReceipt;
    let next: Delivery;
    const writes: Parameters<DispatchRepository['transact']>[0] = [];
    if (reporting) {
      if (delivery.reallocationRequired) throw stateConflict('Dispatch must redirect this delivery before another drop-off.');
      if (pending) throw stateConflict('The shelter must confirm the pending drop-off before another can be reported.');
      if (input.receiptId || quantity <= 0 || quantity > delivery.remainingQuantity) {
        throw ApiError.validationError('Report a positive quantity within the remaining pickup.');
      }
      next = { ...delivery, updatedAt, pendingReceipt: {
        receiptId: randomUUID(), reportedQuantity: quantity, reportedAt: now, ...(input.notes && { notes: input.notes }),
      } };
      writes.push(
        this.repo.check(KeyBuilder.shelter(shelter.shelterId), 'operatorUserId = :operator', { ':operator': shelter.operatorUserId }),
        this.repo.put(dispatchKeys.operatorTask(shelter.operatorUserId, id), { deliveryId: id }),
      );
    } else {
      if (!pending || pending.receiptId !== input.receiptId) throw stateConflict('The pending receipt has changed.');
      if (quantity > pending.reportedQuantity || quantity > delivery.remainingQuantity) {
        throw ApiError.validationError('Confirm a quantity within the reported drop-off.');
      }
      if (quantity !== pending.reportedQuantity && !input.notes) throw ApiError.validationError('Enter a note for the quantity mismatch.');
      const remainingQuantity = delivery.remainingQuantity - quantity;
      next = { ...delivery, updatedAt, deliveredQuantity: delivery.deliveredQuantity + quantity, remainingQuantity,
        status: remainingQuantity === 0 ? 'DELIVERED' : 'IN_TRANSIT',
        lastReceipt: { ...pending, receivedQuantity: quantity, receivedAt: now, receivedBy: user.userId,
          ...(input.notes && { receiptNotes: input.notes }) },
      };
      delete next.pendingReceipt;
      const record = await this.reservation(delivery.reservationId);
      writes.push(
        this.repo.check(KeyBuilder.shelter(shelter.shelterId), 'operatorUserId = :operator', { ':operator': user.userId }),
        this.repo.removeOperatorTask(user.userId, id),
        this.repo.movement(record, 'DELIVERED', quantity, user.userId, 'Shelter receipt confirmed', now, next),
      );
      if (quantity > 0) {
        const request = await this.request(delivery.requestId);
        writes.push(
          this.repo.stock(record, 'pickedUp', 'delivered', now, quantity),
          this.repo.request(request, record.itemType, -quantity, quantity, now),
        );
      }
      if (remainingQuantity === 0) {
        writes.push(
          this.repo.reservation({ ...record, status: 'COMPLETED', updatedAt: nextTimestamp(record.updatedAt, now) }, record),
          this.repo.bundleStatus(record.bundleId, 'PICKED_UP', 'DELIVERED', record, now),
          this.repo.releaseLock(record.volunteerId, id),
          this.repo.delete(dispatchKeys.allocation(record.requestId, id)),
        );
      }
    }

    await this.repo.transact([...writes, this.repo.delivery(next, delivery), this.repo.put(key, { fingerprint, result: next })]);
    const events = [emitRealtime('delivery.status', resourceRooms({
      centerId: delivery.centerId, shelterId: delivery.shelterId, volunteerId: delivery.volunteerId,
    }), {
      deliveryId: delivery.deliveryId, requestId: delivery.requestId, status: next.status,
      receiptPending: Boolean(next.pendingReceipt),
    })];
    if (!reporting) {
      events.push(
        emitRealtime('request.updated', resourceRooms({ shelterId: delivery.shelterId }), {
          requestId: delivery.requestId, shelterId: delivery.shelterId,
        }),
        emitRealtime('inventory.updated', resourceRooms({ centerId: delivery.centerId }), {
          centerId: delivery.centerId, itemType: delivery.itemType,
        }),
      );
    }
    await Promise.all(events);
    return next;
  }

  async tasks(user: AuthenticatedUser, limit: number, cursor?: string) {
    const volunteer = user.role === 'VOLUNTEER';
    const key = volunteer ? KeyBuilder.volunteer(user.userId) : KeyBuilder.user(user.userId);
    const page = await this.repo.listTaskPointers(key.PK, volunteer ? 'TASK#' : 'RECEIPT#', limit, cursor);
    const items = await Promise.all(page.ids.map((id) => this.delivery(id)));
    const data = volunteer ? items.filter((task) => task.volunteerId === user.userId) : (await Promise.all(
      items.filter((task) => task.pendingReceipt).map(async (task) => {
        const shelter = await this.repo.get<ShelterProfile>(KeyBuilder.shelter(task.shelterId));
        return shelter?.operatorUserId === user.userId ? task : null;
      })
    )).filter((item) => item !== null);
    return { data, nextCursor: page.nextCursor };
  }

  async expireDue() {
    const now = this.clock().toISOString();
    let cursor: Record<string, unknown> | undefined;
    let processed = 0;
    const failures: unknown[] = [];
    do {
      const page = await this.repo.db.queryItems<{ reservationId: string }>({
        IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :due AND GSI1SK <= :end',
        ExpressionAttributeValues: { ':due': EXPIRY_PARTITION, ':end': `${now}#~` },
        Limit: 25, ExclusiveStartKey: cursor,
      });
      for (const { reservationId } of page.items) {
        try {
          await this.release(reservationId);
          processed += 1;
        } catch (error) {
          failures.push(error);
        }
      }
      cursor = page.lastEvaluatedKey;
    } while (cursor);
    if (failures.length) throw new AggregateError(failures, `Unable to process ${failures.length} due reservations`);
    return { processed };
  }
}
