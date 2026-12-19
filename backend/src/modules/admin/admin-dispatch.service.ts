import { KeyBuilder } from '../../config/dynamodb';
import type { AuthenticatedUser } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import { haversineDistanceKm } from '../../utils/geo';
import { nextTimestamp } from '../../utils/timestamps';
import { dispatchKeys, type Transaction } from '../dispatch/dispatch.repository';
import { DispatchService, retryConflict, stateConflict } from '../dispatch/dispatch.service';
import { DEFAULT_RADIUS_KM, type ClaimInput, type Delivery, type Reservation } from '../dispatch/dispatch.types';
import type { CentreProfile } from '../inventory/inventory.types';
import { isOpenForAllocation, statusFromRequestTotals } from '../shelters/request-status';
import { SheltersService } from '../shelters/shelters.service';
import type { CancelRequestInput, ShelterProfile, UpdateRequestInput } from '../shelters/shelters.types';
import type { VolunteerProfile } from '../volunteers/volunteers.types';
import { emitRealtime, resourceRooms } from '../realtime/realtime.events';

type Assignment = Omit<ClaimInput, 'volunteerId'> & { volunteerId: string };
type Redirect = { deliveryId: string; reason: string; volunteerId?: string; requestId?: string };

export class AdminDispatchService {
  constructor(readonly dispatch: DispatchService, private readonly shelters: SheltersService) {}

  private get repo() { return this.dispatch.repo; }

  async assign(user: AuthenticatedUser, assignments: Assignment[], reason: string | undefined, idempotencyKey: string) {
    if (new Set(assignments.map(({ centerId }) => centerId)).size !== assignments.length ||
      new Set(assignments.map(({ volunteerId }) => volunteerId)).size !== assignments.length ||
      new Set(assignments.map(({ requestId, itemType }) => `${requestId}:${itemType}`)).size !== 1) {
      throw ApiError.validationError('Use distinct centres and volunteers for a single request item.');
    }
    const key = dispatchKeys.replay(user.userId, 'assign', idempotencyKey);
    const fingerprint = JSON.stringify([assignments, reason]);
    return retryConflict(async () => {
      const replay = await this.dispatch.replay<Reservation[]>(key, fingerprint);
      if (replay) return replay;
      const { requestId, itemType } = assignments[0];
      const request = await this.dispatch.request(requestId);
      const now = new Date().toISOString();
      const total = assignments.reduce((sum, item) => sum + item.quantity, 0);
      let requestWrite: Transaction[number];
      let prepared: Awaited<ReturnType<DispatchService['prepareClaim']>>[];
      try {
        requestWrite = this.repo.request(request, itemType, total, 0, now);
        prepared = await Promise.all(assignments.map((input) => this.dispatch.prepareClaim(user, input, input.volunteerId, request, now)));
      } catch (error) {
        const winner = await this.dispatch.replay<Reservation[]>(key, fingerprint);
        if (winner) return winner;
        throw error;
      }
      const reservations = prepared.map(({ record }) => record);
      const unique = new Set<string>();
      const writes = prepared.flatMap(({ writes }) => writes).filter((write) => {
        if (write.ConditionCheck?.Key?.PK !== KeyBuilder.shelter(request.shelterId).PK) return true;
        if (unique.has(request.shelterId)) return false;
        unique.add(request.shelterId);
        return true;
      });
      await this.repo.transact([
        requestWrite, ...writes, this.repo.put(key, { fingerprint, result: reservations }),
        this.repo.audit(requestId, user.userId, 'ASSIGNED', reason ?? 'Approved recommendation', now, { reservations }),
      ]);
      await Promise.all([
        emitRealtime('request.updated', resourceRooms({ shelterId: request.shelterId }), {
          requestId, shelterId: request.shelterId,
        }),
        ...reservations.flatMap((reservation) => [
          emitRealtime('delivery.assigned', resourceRooms({
            centerId: reservation.centerId, shelterId: reservation.shelterId, volunteerId: reservation.volunteerId,
          }), {
            deliveryId: reservation.deliveryId, requestId: reservation.requestId, centerId: reservation.centerId,
            shelterId: reservation.shelterId, volunteerId: reservation.volunteerId, status: 'ASSIGNED',
          }),
          emitRealtime('inventory.updated', resourceRooms({ centerId: reservation.centerId }), {
            centerId: reservation.centerId, itemType: reservation.itemType,
          }),
        ]),
      ]);
      return reservations;
    }, 'The assignment changed concurrently. Refresh recommendations.');
  }

  private async candidateDestinations(delivery: Delivery) {
    if (!delivery.reallocationRequired || delivery.pendingReceipt || delivery.status !== 'IN_TRANSIT') return [];
    const origin = await this.repo.get<VolunteerProfile>(KeyBuilder.volunteer(delivery.volunteerId));
    if (!origin?.geohash) return [];
    const results = [];
    let cursor: string | undefined;
    do {
      const page = await this.shelters.listOpenRequests({ itemType: delivery.itemType, limit: 50, cursor });
      const available = page.items.filter((request) => request.shelterId !== delivery.shelterId && request.items.some((line) =>
        line.itemType === delivery.itemType && line.outstandingQuantity >= delivery.remainingQuantity));
      const destinations = await Promise.all(available.map(async (request) => {
        const shelter = await this.repo.get<ShelterProfile>(KeyBuilder.shelter(request.shelterId));
        if (shelter?.status !== 'ACTIVE') return null;
        const distanceKm = haversineDistanceKm(origin, shelter);
        if (distanceKm > DEFAULT_RADIUS_KM) return null;
        return { requestId: request.requestId, shelterId: shelter.shelterId, shelterName: shelter.name, distanceKm,
          urgency: request.urgency, location: { latitude: shelter.latitude, longitude: shelter.longitude } };
      }));
      results.push(...destinations.filter((item) => item !== null));
      cursor = page.nextCursor;
    } while (cursor);
    const urgency = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
    return results.sort((a, b) => urgency.indexOf(a.urgency) - urgency.indexOf(b.urgency) || a.distanceKm - b.distanceKm).slice(0, 5);
  }

  async destinations(deliveryId: string) {
    return this.candidateDestinations(await this.dispatch.delivery(deliveryId));
  }

  async reassign(user: AuthenticatedUser, input: Redirect, idempotencyKey: string) {
    const key = dispatchKeys.replay(user.userId, 'reassign', idempotencyKey);
    const fingerprint = JSON.stringify(input);
    return retryConflict(async () => {
      const replay = await this.dispatch.replay<Delivery>(key, fingerprint);
      if (replay) return replay;
      const delivery = await this.dispatch.delivery(input.deliveryId);
      const [reservation, request] = await Promise.all([
        this.dispatch.reservation(delivery.reservationId), this.dispatch.request(delivery.requestId),
      ]);
      const now = new Date().toISOString();
      let next: Delivery = { ...delivery, updatedAt: nextTimestamp(delivery.updatedAt, now) };
      let reservationChange: Reservation = { ...reservation, updatedAt: nextTimestamp(reservation.updatedAt, now) };
      const writes: Transaction = [];

      if (input.requestId) {
        if (!delivery.reallocationRequired || delivery.status !== 'IN_TRANSIT' || delivery.pendingReceipt ||
          reservation.status !== 'PICKED_UP') throw stateConflict('This delivery cannot be redirected while a receipt is pending or reallocation is unnecessary.');
        const destination = await this.dispatch.request(input.requestId);
        if (destination.shelterId === request.shelterId || !isOpenForAllocation(destination.status) ||
          !destination.items.some((line) => line.itemType === delivery.itemType && line.outstandingQuantity >= delivery.remainingQuantity)) {
          throw stateConflict('The destination no longer needs the whole remaining load.');
        }
        const [shelter, volunteer] = await Promise.all([
          this.repo.get<ShelterProfile>(KeyBuilder.shelter(destination.shelterId)),
          this.repo.get<VolunteerProfile>(KeyBuilder.volunteer(delivery.volunteerId)),
        ]);
        if (!shelter || shelter.status !== 'ACTIVE' || !volunteer?.geohash || haversineDistanceKm(volunteer, shelter) > DEFAULT_RADIUS_KM) {
          throw stateConflict('That shelter is outside the delivery service radius or is inactive.');
        }
        next = { ...next, requestId: destination.requestId, shelterId: destination.shelterId, reallocationRequired: false };
        reservationChange = { ...reservationChange, requestId: next.requestId, shelterId: next.shelterId };
        writes.push(
          this.repo.check(KeyBuilder.shelter(shelter.shelterId), '#status = :active AND latitude = :lat AND longitude = :lng',
            { ':active': 'ACTIVE', ':lat': shelter.latitude, ':lng': shelter.longitude }, { '#status': 'status' }),
          this.repo.check(KeyBuilder.volunteer(volunteer.volunteerId), 'latitude = :lat AND longitude = :lng',
            { ':lat': volunteer.latitude, ':lng': volunteer.longitude }),
          this.repo.request(request, delivery.itemType, -delivery.remainingQuantity, 0, now),
          this.repo.request(destination, delivery.itemType, delivery.remainingQuantity, 0, now),
          this.repo.delete(dispatchKeys.allocation(request.requestId, delivery.deliveryId)),
          this.repo.put(dispatchKeys.allocation(destination.requestId, delivery.deliveryId), { deliveryId: delivery.deliveryId, createdAt: now }),
          this.repo.put(dispatchKeys.allocationHistory(destination.requestId, now, delivery.deliveryId), {
            deliveryId: delivery.deliveryId, createdAt: now,
          }),
          this.repo.audit(destination.requestId, user.userId, 'REDIRECTED_IN', input.reason, now, {
            deliveryId: delivery.deliveryId, fromRequestId: request.requestId, quantity: delivery.remainingQuantity,
          }),
        );
      } else {
        if (!input.volunteerId || input.volunteerId === delivery.volunteerId ||
          !['ACTIVE', 'CONFIRMED'].includes(reservation.status) || reservation.expiresAt <= now ||
          !['ASSIGNED', 'PICKUP_PENDING'].includes(delivery.status)) throw stateConflict('Only a live unpicked task can change volunteers.');
        const [volunteer, centre] = await Promise.all([
          this.repo.get<VolunteerProfile>(KeyBuilder.volunteer(input.volunteerId)),
          this.repo.get<CentreProfile>(KeyBuilder.centre(delivery.centerId)),
        ]);
        if (!volunteer?.geohash || volunteer.availability !== 'AVAILABLE' ||
          volunteer.carryingCapacity < delivery.quantity || !centre || centre.status !== 'ACTIVE' ||
          haversineDistanceKm(volunteer, centre) > DEFAULT_RADIUS_KM) throw stateConflict('The new volunteer is ineligible.');
        next = { ...next, volunteerId: input.volunteerId, status: 'ASSIGNED' };
        reservationChange = { ...reservationChange, volunteerId: input.volunteerId, status: 'ACTIVE' };
        writes.push(
          this.repo.check(KeyBuilder.volunteer(input.volunteerId),
            'availability = :available AND carryingCapacity >= :q AND latitude = :lat AND longitude = :lng',
            { ':available': 'AVAILABLE', ':q': delivery.quantity, ':lat': volunteer.latitude, ':lng': volunteer.longitude }),
          this.repo.releaseLock(delivery.volunteerId, delivery.deliveryId),
          this.repo.put(dispatchKeys.volunteerLock(input.volunteerId), { deliveryId: delivery.deliveryId }),
          this.repo.delete(KeyBuilder.volunteerTask(delivery.volunteerId, delivery.deliveryId)),
          this.repo.put(KeyBuilder.volunteerTask(input.volunteerId, delivery.deliveryId), { deliveryId: delivery.deliveryId }),
        );
      }

      await this.repo.transact([
        ...writes, this.repo.delivery(next, delivery), this.repo.reservation(reservationChange, reservation, input.volunteerId ? 'live' : undefined, now),
        this.repo.put(key, { fingerprint, result: next }),
        this.repo.audit(request.requestId, user.userId, input.requestId ? 'REDIRECTED_OUT' : 'VOLUNTEER_CHANGED', input.reason, now, {
          deliveryId: delivery.deliveryId, fromShelterId: delivery.shelterId, toShelterId: next.shelterId,
          fromVolunteerId: delivery.volunteerId, toVolunteerId: next.volunteerId, quantity: delivery.remainingQuantity,
        }),
      ]);
      const eventPublishes = [emitRealtime(input.requestId ? 'delivery.status' : 'delivery.assigned', resourceRooms({
        centerId: next.centerId,
        shelterId: request.shelterId,
        volunteerId: delivery.volunteerId,
      }).concat(resourceRooms({
        shelterId: next.shelterId,
        volunteerId: next.volunteerId,
      })), {
        deliveryId: next.deliveryId, requestId: next.requestId, centerId: next.centerId,
        shelterId: next.shelterId, volunteerId: next.volunteerId, status: next.status,
      })];
      if (input.requestId) {
        eventPublishes.push(
          emitRealtime('request.updated', resourceRooms({ shelterId: request.shelterId }), {
            requestId: request.requestId, shelterId: request.shelterId,
          }),
          emitRealtime('request.updated', resourceRooms({ shelterId: next.shelterId }), {
            requestId: next.requestId, shelterId: next.shelterId,
          }),
        );
      }
      await Promise.all(eventPublishes);
      return next;
    }, 'This delivery changed concurrently. Refresh dispatch.');
  }

  async emergency(user: AuthenticatedUser, requestId: string, reason: string) {
    return retryConflict(async () => {
      const request = await this.dispatch.request(requestId);
      if (['CANCELLED', 'FULFILLED'].includes(request.status)) throw stateConflict('The shelter request is closed.');
      const now = new Date().toISOString();
      const next = { ...request, urgency: 'CRITICAL' as const, emergencyReason: reason };
      await this.repo.transact([
        this.repo.writeRequest(request, next, now),
        this.repo.audit(requestId, user.userId, 'EMERGENCY', reason, now, { previousUrgency: request.urgency }),
      ]);
      await emitRealtime('emergency.created', resourceRooms({ shelterId: request.shelterId }), {
        requestId, shelterId: request.shelterId, urgency: 'CRITICAL',
      });
      return { ...next, updatedAt: nextTimestamp(request.updatedAt, now) };
    }, 'This request changed concurrently. Refresh dispatch.');
  }

  async changeDemand(user: AuthenticatedUser, id: string, input: UpdateRequestInput, cancellation?: CancelRequestInput) {
    return retryConflict(async () => {
      await this.shelters.getRequest(user, id);
      const request = await this.dispatch.request(id);
      if (['CANCELLED', 'FULFILLED'].includes(request.status)) throw stateConflict('The shelter request is closed.');
      const now = new Date().toISOString();
      const requested = new Map((input.items ?? request.items.map(({ itemType, requestedQuantity }) => ({
        itemType, quantity: requestedQuantity,
      }))).map(({ itemType, quantity }) => [itemType, quantity]));
      const deliveries = request.items.some((item) => item.allocatedQuantity > 0) ? await this.activeAllocations(id) : [];
      const next = { ...request, ...(input.urgency && { urgency: input.urgency }),
        ...(input.notes !== undefined && { notes: input.notes }),
        ...(cancellation && { status: 'CANCELLED' as const, cancelledBy: user.userId, cancelledAt: now, cancellationReason: cancellation.reason }),
      };
      const released = new Map<string, { reservation: Reservation; quantity: number }>();
      const releasedIds: string[] = [];
      const flaggedIds: string[] = [];
      const writes: Transaction = [];
      const reason = cancellation?.reason ?? (cancellation ? 'Shelter cancelled the request' : 'Shelter reduced the request');

      for (const line of request.items) {
        const active = deliveries.filter((delivery) => delivery.itemType === line.itemType);
        if (active.reduce((sum, item) => sum + item.remainingQuantity, 0) !== line.allocatedQuantity) {
          throw stateConflict('Active allocations need reconciliation before this request can change.');
        }
        const target = requested.get(line.itemType) ?? 0;
        if (!cancellation && target < line.fulfilledQuantity) throw stateConflict('Demand cannot be reduced below the quantity already received.');
        let excess = cancellation ? line.allocatedQuantity : Math.max(0, line.fulfilledQuantity + line.allocatedQuantity - target);
        let allocatedQuantity = line.allocatedQuantity;
        for (const delivery of active.filter((item) => item.status !== 'IN_TRANSIT')) {
          if (excess <= 0) break;
          const reservation = await this.dispatch.reservation(delivery.reservationId);
          const stockKey = `${reservation.centerId}:${reservation.itemType}`;
          const release = released.get(stockKey);
          released.set(stockKey, { reservation, quantity: (release?.quantity ?? 0) + reservation.quantity });
          allocatedQuantity -= reservation.quantity;
          excess -= reservation.quantity;
          releasedIds.push(delivery.deliveryId);
          writes.push(
            this.repo.reservation({ ...reservation, status: 'CANCELLED', updatedAt: nextTimestamp(reservation.updatedAt, now) }, reservation),
            this.repo.delivery({ ...delivery, status: 'CANCELLED', remainingQuantity: 0, updatedAt: nextTimestamp(delivery.updatedAt, now) }, delivery),
            this.repo.bundleStatus(reservation.bundleId, 'RESERVED', 'AVAILABLE', reservation, now),
            this.repo.releaseLock(delivery.volunteerId, delivery.deliveryId),
            this.repo.delete(dispatchKeys.allocation(id, delivery.deliveryId)),
            this.repo.movement(reservation, 'RETURNED', reservation.quantity, user.userId, reason, now),
          );
        }
        for (const delivery of active.filter((item) => item.status === 'IN_TRANSIT')) {
          const flag = excess > 0;
          if (flag) {
            excess -= delivery.remainingQuantity;
            flaggedIds.push(delivery.deliveryId);
          }
          if (Boolean(delivery.reallocationRequired) !== flag) {
            writes.push(this.repo.delivery({ ...delivery, reallocationRequired: flag, updatedAt: nextTimestamp(delivery.updatedAt, now) }, delivery));
          }
        }
        line.allocatedQuantity = allocatedQuantity;
        line.requestedQuantity = target;
        line.outstandingQuantity = cancellation ? 0 : Math.max(0, target - line.fulfilledQuantity - allocatedQuantity);
        requested.delete(line.itemType);
      }
      next.items = [...request.items.filter((line) => line.requestedQuantity || line.allocatedQuantity || line.fulfilledQuantity),
        ...Array.from(requested, ([itemType, requestedQuantity]) => ({
          itemType, requestedQuantity, allocatedQuantity: 0, fulfilledQuantity: 0, outstandingQuantity: requestedQuantity,
        }))];
      if (next.items.length === 0) throw ApiError.validationError('At least one request line is required.');
      for (const { reservation, quantity } of released.values()) {
        writes.push(this.repo.stock(reservation, 'reserved', 'available', now, quantity, { next: 0 }));
      }
      if (writes.length > 98) {
        throw ApiError.conflict('Release some reservations before retrying this atomic change.', 'STATE_CONFLICT', { deliveries: releasedIds });
      }
      await this.repo.transact([
        ...writes, this.repo.writeRequest(request, next, now),
        this.repo.audit(id, user.userId, cancellation ? 'CANCELLED_REQUEST' : 'UPDATED_DEMAND', reason, now, {
          releasedDeliveryIds: releasedIds, flaggedDeliveryIds: flaggedIds,
        }),
      ]);
      const eventPublishes = [emitRealtime('request.updated', resourceRooms({ shelterId: request.shelterId }), {
        requestId: id, shelterId: request.shelterId, status: next.status,
      })];
      for (const delivery of deliveries) {
        if (!releasedIds.includes(delivery.deliveryId) && !flaggedIds.includes(delivery.deliveryId)) continue;
        const released = releasedIds.includes(delivery.deliveryId);
        eventPublishes.push(emitRealtime('delivery.status', resourceRooms({
          centerId: delivery.centerId, shelterId: delivery.shelterId, volunteerId: delivery.volunteerId,
        }), { deliveryId: delivery.deliveryId, requestId: id, status: released ? 'CANCELLED' : delivery.status,
          reallocationRequired: flaggedIds.includes(delivery.deliveryId) }));
      }
      for (const { reservation } of released.values()) {
        eventPublishes.push(emitRealtime('inventory.updated', resourceRooms({ centerId: reservation.centerId }), {
          centerId: reservation.centerId, itemType: reservation.itemType,
        }));
      }
      await Promise.all(eventPublishes);
      return { ...next, itemTypes: next.items.map(({ itemType }) => itemType),
        status: statusFromRequestTotals(next.items, next.status), updatedAt: nextTimestamp(request.updatedAt, now) };
    }, 'The request changed concurrently. Refresh and retry the demand change.');
  }

  private async activeAllocations(requestId: string) {
    const items: Delivery[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.repo.listTaskPointers(KeyBuilder.requestLookup(requestId).PK, 'ALLOCATION#', 100, cursor);
      const deliveries = await Promise.all(page.ids.map((id) => this.dispatch.delivery(id)));
      items.push(...deliveries.filter((item) => item.requestId === requestId && ['ASSIGNED', 'PICKUP_PENDING', 'IN_TRANSIT'].includes(item.status)));
      cursor = page.nextCursor;
    } while (cursor);
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.deliveryId.localeCompare(a.deliveryId));
  }
}
