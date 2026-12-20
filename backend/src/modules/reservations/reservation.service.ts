import { createHash, randomUUID } from 'node:crypto';
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import {
  getTransactionCancellationReasons,
  isConditionalCheckFailure,
  isConditionalFailureReason,
} from '../../config/dynamodb';
import type { BundleVerificationPort } from '../../services/bundleVerification';
import type { AuthenticatedUser } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import type { InventoryService } from '../inventory/inventory.service';
import type { SheltersService } from '../shelters/shelters.service';
import type { VolunteersService } from '../volunteers/volunteers.service';
import { ReservationRepository } from './reservation.repository';
import type {
  CancelReservationInput,
  CreateReservationInput,
  ExpiryResult,
  ReservationRecord,
} from './reservation.types';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

export interface ReservationDeliveryPort {
  buildInitialDeliveryPutItem(params: {
    deliveryId: string;
    reservationId: string;
    requestId: string;
    centerId: string;
    shelterId: string;
    volunteerId: string;
    bundleId?: string;
    itemType: ReservationRecord['itemType'];
    quantity: number;
    timestamp: string;
  }): TransactItem;
  buildDeliveryStatusUpdateItem(params: {
    deliveryId: string;
    expectedStatuses: string[];
    nextStatus: 'PICKUP_PENDING' | 'EXCEPTION';
    reason?: string;
    timestamp: string;
  }): TransactItem;
}

const DEFAULT_RESERVATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60; // 24 hours (cleanup only)

function fingerprintRequest(payload: Record<string, unknown>): string {
  const ordered = Object.keys(payload)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      if (payload[key] !== undefined) {
        acc[key] = payload[key];
      }
      return acc;
    }, {});
  return createHash('sha256').update(JSON.stringify(ordered)).digest('hex');
}

export class ReservationService {
  private readonly repo: ReservationRepository;
  private readonly inventoryService: InventoryService;
  private readonly sheltersService: SheltersService;
  private readonly volunteersService: VolunteersService;
  private readonly deliveryPort: ReservationDeliveryPort;
  private readonly bundlePort: BundleVerificationPort;
  private readonly reservationWindowMs: number;

  constructor(deps: {
    repo: ReservationRepository;
    inventoryService: InventoryService;
    sheltersService: SheltersService;
    volunteersService: VolunteersService;
    deliveryPort: ReservationDeliveryPort;
    bundlePort: BundleVerificationPort;
    reservationWindowMs?: number;
  }) {
    this.repo = deps.repo;
    this.inventoryService = deps.inventoryService;
    this.sheltersService = deps.sheltersService;
    this.volunteersService = deps.volunteersService;
    this.deliveryPort = deps.deliveryPort;
    this.bundlePort = deps.bundlePort;
    this.reservationWindowMs = deps.reservationWindowMs ?? DEFAULT_RESERVATION_TTL_MS;
  }

  async createReservation(
    user: AuthenticatedUser,
    idempotencyKey: string | undefined,
    input: CreateReservationInput,
  ): Promise<ReservationRecord> {
    if (!idempotencyKey || !idempotencyKey.trim()) {
      throw ApiError.invalidRequest('Idempotency-Key header is required');
    }
    const cleanKey = idempotencyKey.trim();
    if (cleanKey.length > 128 || !/^[A-Za-z0-9_.:-]+$/.test(cleanKey)) {
      throw ApiError.invalidRequest('Idempotency-Key header contains invalid characters');
    }

    if (user.role !== 'VOLUNTEER' && user.role !== 'ADMIN') {
      throw ApiError.forbidden('Only eligible volunteers or administrators can create reservations');
    }

    const volunteerId =
      user.role === 'ADMIN' && input.volunteerId ? input.volunteerId : user.userId;

    if (user.role === 'VOLUNTEER' && input.volunteerId && input.volunteerId !== user.userId) {
      throw ApiError.forbidden('Volunteers cannot create reservations for another volunteer');
    }

    const operation = 'CREATE_RESERVATION';
    const requestFingerprint = fingerprintRequest({
      centerId: input.centerId,
      itemType: input.itemType,
      quantity: input.quantity,
      requestId: input.requestId,
      bundleId: input.bundleId,
      volunteerId,
    });

    // Check existing idempotency record first
    const existingIdem = await this.repo.getIdempotencyRecord(
      user.userId,
      operation,
      cleanKey,
    );
    if (existingIdem) {
      if (existingIdem.requestFingerprint !== requestFingerprint) {
        throw ApiError.conflict(
          'Idempotency-Key was already used with a different request payload',
          'IDEMPOTENCY_CONFLICT',
        );
      }
      if (existingIdem.status === 'COMPLETED') {
        return existingIdem.responseBody as unknown as ReservationRecord;
      }
      throw ApiError.conflict(
        'A reservation request with this Idempotency-Key is currently in progress',
        'IDEMPOTENCY_CONFLICT',
      );
    }

    // Validate volunteer availability and carrying capacity
    const volunteer = await this.volunteersService.getVolunteerForDispatch(volunteerId);
    if (!volunteer) {
      throw ApiError.notFound('Volunteer profile not found');
    }
    if (volunteer.availability !== 'AVAILABLE') {
      throw ApiError.conflict('Volunteer is not currently AVAILABLE', 'STATE_CONFLICT');
    }
    if (volunteer.carryingCapacity < input.quantity) {
      throw ApiError.conflict(
        `Volunteer carrying capacity (${volunteer.carryingCapacity}) is less than requested quantity (${input.quantity})`,
        'STATE_CONFLICT',
      );
    }

    // Validate shelter request
    const shelterRequest = await this.sheltersService.getRequestForAllocation(input.requestId);
    if (!shelterRequest) {
      throw ApiError.notFound('Shelter request not found');
    }
    if (
      shelterRequest.status !== 'OPEN' &&
      shelterRequest.status !== 'PARTIALLY_ALLOCATED'
    ) {
      throw ApiError.conflict(
        `Shelter request in status ${shelterRequest.status} cannot accept new reservations`,
        'STATE_CONFLICT',
      );
    }

    // Validate bundle if supplied
    if (input.bundleId) {
      const bundle = await this.bundlePort.getBundle(input.bundleId);
      if (!bundle) {
        throw ApiError.notFound(`Bundle ${input.bundleId} not found`);
      }
      if (bundle.centerId !== input.centerId || bundle.itemType !== input.itemType) {
        throw ApiError.conflict(
          'Bundle does not match the requested centre or item type',
          'STATE_CONFLICT',
        );
      }
      if (bundle.status !== 'AVAILABLE') {
        throw ApiError.conflict(
          `Bundle is in status ${bundle.status} and cannot be reserved`,
          'STATE_CONFLICT',
        );
      }
    }

    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + this.reservationWindowMs).toISOString();
    const ttl = Math.floor((nowMs + this.reservationWindowMs) / 1000) + IDEMPOTENCY_TTL_SECONDS;
    const reservationId = randomUUID();
    const deliveryId = randomUUID();
    const eventId = randomUUID();

    const reservation: ReservationRecord = {
      reservationId,
      deliveryId,
      centerId: input.centerId,
      shelterId: shelterRequest.shelterId,
      requestId: input.requestId,
      volunteerId,
      ...(input.bundleId ? { bundleId: input.bundleId } : {}),
      itemType: input.itemType,
      quantity: input.quantity,
      status: 'ACTIVE',
      createdBy: user.userId,
      createdAt: now,
      updatedAt: now,
      expiresAt,
      ttl,
    };

    const stockPrepared = this.inventoryService.prepareStockReservationItems({
      centerId: input.centerId,
      itemType: input.itemType,
      quantity: input.quantity,
      reservationId,
      actorId: user.userId,
      reason: `Reserved for request ${input.requestId}`,
      timestamp: now,
    });

    const requestAlloc = this.sheltersService.prepareRequestAllocationItem({
      request: shelterRequest,
      itemType: input.itemType,
      quantity: input.quantity,
      timestamp: now,
    });

    const transactItems: TransactItem[] = [
      // Index 0: Idempotency record
      this.repo.buildIdempotencyPutItem({
        actorId: user.userId,
        operation,
        key: cleanKey,
        requestFingerprint,
        status: 'COMPLETED',
        reservationId,
        responseBody: reservation as unknown as Record<string, unknown>,
        createdAt: now,
        ttl: Math.floor(nowMs / 1000) + IDEMPOTENCY_TTL_SECONDS,
      }),
      // Index 1: Stock update (available >= :q), Index 2: Stock movement Put
      ...stockPrepared.transactItems,
      // Index 3: Reservation record Put
      this.repo.buildCreateReservationPutItem(reservation),
      // Index 4: Reservation audit event Put
      this.repo.buildReservationEventPutItem({
        reservationId,
        eventId,
        fromStatus: null,
        toStatus: 'ACTIVE',
        actorId: user.userId,
        timestamp: now,
      }),
      // Index 5: Delivery record Put
      this.deliveryPort.buildInitialDeliveryPutItem({
        deliveryId,
        reservationId,
        requestId: input.requestId,
        centerId: input.centerId,
        shelterId: shelterRequest.shelterId,
        volunteerId,
        bundleId: input.bundleId,
        itemType: input.itemType,
        quantity: input.quantity,
        timestamp: now,
      }),
      // Index 6: Shelter request allocation Update
      requestAlloc.transactItem,
    ];

    const bundleIndex = input.bundleId ? transactItems.length : -1;
    if (input.bundleId) {
      transactItems.push(
        this.bundlePort.buildBundleStatusUpdateItem({
          bundleId: input.bundleId,
          expectedStatus: 'AVAILABLE',
          nextStatus: 'RESERVED',
          timestamp: now,
        }),
      );
    }

    try {
      await this.repo.executeTransaction(transactItems);
    } catch (error) {
      const reasons = getTransactionCancellationReasons(error);
      if (reasons !== null) {
        if (isConditionalFailureReason(reasons, 0)) {
          const raceIdem = await this.repo.getIdempotencyRecord(
            user.userId,
            operation,
            cleanKey,
          );
          if (raceIdem && raceIdem.requestFingerprint === requestFingerprint) {
            return raceIdem.responseBody as unknown as ReservationRecord;
          }
          throw ApiError.conflict(
            'Idempotency-Key was already used with a different request payload',
            'IDEMPOTENCY_CONFLICT',
          );
        }
        if (isConditionalFailureReason(reasons, 1)) {
          throw ApiError.conflict(
            'Insufficient available inventory to satisfy reservation',
            'INSUFFICIENT_INVENTORY',
          );
        }
        if (isConditionalFailureReason(reasons, 3)) {
          throw ApiError.conflict('Reservation identifier conflict', 'CONFLICT');
        }
        if (isConditionalFailureReason(reasons, 6)) {
          throw ApiError.conflict(
            'Shelter request was modified concurrently or is no longer open',
            'STATE_CONFLICT',
          );
        }
        if (bundleIndex >= 0 && isConditionalFailureReason(reasons, bundleIndex)) {
          throw ApiError.conflict(
            'Bundle is no longer available for reservation',
            'STATE_CONFLICT',
          );
        }
        throw ApiError.conflict(
          'Reservation could not be completed due to a concurrent state conflict',
          'STATE_CONFLICT',
        );
      }
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          'Reservation could not be completed due to a concurrent state conflict',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    return reservation;
  }

  async confirmReservation(
    user: AuthenticatedUser,
    reservationId: string,
  ): Promise<ReservationRecord> {
    const reservation = await this.repo.getReservationById(reservationId);
    if (!reservation) {
      throw ApiError.notFound('Reservation not found', 'RESERVATION_NOT_FOUND');
    }

    if (user.role !== 'ADMIN' && reservation.volunteerId !== user.userId) {
      throw ApiError.forbidden('Only the assigned volunteer or an admin can confirm this reservation');
    }

    if (reservation.status !== 'ACTIVE') {
      throw ApiError.conflict(
        `Reservation in status ${reservation.status} cannot be confirmed`,
        'STATE_CONFLICT',
      );
    }

    if (Date.parse(reservation.expiresAt) <= Date.now()) {
      throw ApiError.conflict('Reservation has expired and cannot be confirmed', 'STATE_CONFLICT');
    }

    const now = new Date().toISOString();
    const eventId = randomUUID();

    try {
      await this.repo.executeTransaction([
        this.repo.buildReservationStatusUpdateItem({
          reservationId,
          expectedStatus: 'ACTIVE',
          nextStatus: 'CONFIRMED',
          actorId: user.userId,
          timestamp: now,
        }),
        this.repo.buildReservationEventPutItem({
          reservationId,
          eventId,
          fromStatus: 'ACTIVE',
          toStatus: 'CONFIRMED',
          actorId: user.userId,
          timestamp: now,
        }),
        this.deliveryPort.buildDeliveryStatusUpdateItem({
          deliveryId: reservation.deliveryId,
          expectedStatuses: ['ASSIGNED'],
          nextStatus: 'PICKUP_PENDING',
          timestamp: now,
        }),
      ]);
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          'Reservation was already confirmed, cancelled, or expired',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    return {
      ...reservation,
      status: 'CONFIRMED',
      confirmedAt: now,
      confirmedBy: user.userId,
      updatedAt: now,
    };
  }

  private async releaseUnpickedReservation(params: {
    reservation: ReservationRecord;
    targetStatus: 'CANCELLED' | 'EXPIRED';
    actorId: string;
    reason?: string;
    timestamp: string;
  }): Promise<void> {
    const { reservation, targetStatus, actorId, reason, timestamp } = params;
    const shelterRequest = await this.sheltersService.getRequestForAllocation(
      reservation.requestId,
    );

    const stockRelease = this.inventoryService.prepareStockReleaseItems({
      centerId: reservation.centerId,
      itemType: reservation.itemType,
      quantity: reservation.quantity,
      reservationId: reservation.reservationId,
      actorId,
      reason: reason ?? `Reservation ${targetStatus.toLowerCase()}`,
      timestamp,
    });

    const eventId = randomUUID();
    const transactItems: TransactItem[] = [
      this.repo.buildReservationStatusUpdateItem({
        reservationId: reservation.reservationId,
        expectedStatus: reservation.status,
        nextStatus: targetStatus,
        actorId,
        timestamp,
        reason,
        removeActiveIndex: true,
      }),
      this.repo.buildReservationEventPutItem({
        reservationId: reservation.reservationId,
        eventId,
        fromStatus: reservation.status,
        toStatus: targetStatus,
        actorId,
        reason,
        timestamp,
      }),
      ...stockRelease.transactItems,
      this.deliveryPort.buildDeliveryStatusUpdateItem({
        deliveryId: reservation.deliveryId,
        expectedStatuses: ['ASSIGNED', 'PICKUP_PENDING'],
        nextStatus: 'EXCEPTION',
        reason: reason ?? `RESERVATION_${targetStatus}`,
        timestamp,
      }),
    ];

    if (shelterRequest && shelterRequest.status !== 'CANCELLED' && shelterRequest.status !== 'FULFILLED') {
      const reqRelease = this.sheltersService.prepareRequestReleaseItem({
        request: shelterRequest,
        itemType: reservation.itemType,
        quantity: reservation.quantity,
        timestamp,
      });
      transactItems.push(reqRelease.transactItem);
    }

    if (reservation.bundleId) {
      transactItems.push(
        this.bundlePort.buildBundleStatusUpdateItem({
          bundleId: reservation.bundleId,
          expectedStatus: 'RESERVED',
          nextStatus: 'AVAILABLE',
          timestamp,
        }),
      );
    }

    await this.repo.executeTransaction(transactItems);
  }

  async cancelReservation(
    user: AuthenticatedUser,
    reservationId: string,
    input: CancelReservationInput,
  ): Promise<ReservationRecord> {
    const reservation = await this.repo.getReservationById(reservationId);
    if (!reservation) {
      throw ApiError.notFound('Reservation not found', 'RESERVATION_NOT_FOUND');
    }

    if (user.role !== 'ADMIN' && reservation.volunteerId !== user.userId) {
      throw ApiError.forbidden('Only the assigned volunteer or an admin can cancel this reservation');
    }

    if (reservation.status !== 'ACTIVE' && reservation.status !== 'CONFIRMED') {
      throw ApiError.conflict(
        `Reservation in status ${reservation.status} cannot be cancelled`,
        'STATE_CONFLICT',
      );
    }

    const now = new Date().toISOString();
    try {
      await this.releaseUnpickedReservation({
        reservation,
        targetStatus: 'CANCELLED',
        actorId: user.userId,
        reason: input.reason,
        timestamp: now,
      });
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          'Reservation was already cancelled, picked up, or expired concurrently',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    return {
      ...reservation,
      status: 'CANCELLED',
      cancelledAt: now,
      cancelledBy: user.userId,
      ...(input.reason ? { cancellationReason: input.reason } : {}),
      updatedAt: now,
    };
  }

  /**
   * Track D EventBridge Scheduler expiry integration contract.
   * Safe to invoke repeatedly; releases stock at most once.
   */
  async listDueReservations(nowIso = new Date().toISOString(), limit = 50): Promise<ReservationRecord[]> {
    return this.repo.listDueActiveReservations(nowIso, limit);
  }

  async expireReservation(
    reservationId: string,
    nowIso = new Date().toISOString(),
  ): Promise<ExpiryResult> {
    const reservation = await this.repo.getReservationById(reservationId);
    if (!reservation) {
      return { reservationId, expired: false, reason: 'NOT_FOUND' };
    }
    if (reservation.status !== 'ACTIVE') {
      return { reservationId, expired: false, reason: 'NOT_ACTIVE' };
    }
    if (Date.parse(reservation.expiresAt) > Date.parse(nowIso)) {
      return { reservationId, expired: false, reason: 'NOT_EXPIRED' };
    }

    try {
      await this.releaseUnpickedReservation({
        reservation,
        targetStatus: 'EXPIRED',
        actorId: 'SYSTEM_EXPIRY_WORKER',
        reason: 'Reservation expired before confirmation or pickup',
        timestamp: nowIso,
      });
      return {
        reservationId,
        expired: true,
        releasedQuantity: reservation.quantity,
      };
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        return { reservationId, expired: false, reason: 'STATE_CONFLICT' };
      }
      throw error;
    }
  }

  // Internal service helpers for DeliveryService
  async getReservationForDelivery(reservationId: string): Promise<ReservationRecord | null> {
    return this.repo.getReservationById(reservationId);
  }

  buildReservationPickupUpdateItems(params: {
    reservation: ReservationRecord;
    actorId: string;
    timestamp: string;
  }): TransactItem[] {
    return [
      this.repo.buildReservationStatusUpdateItem({
        reservationId: params.reservation.reservationId,
        expectedStatus: params.reservation.status,
        nextStatus: 'PICKED_UP',
        actorId: params.actorId,
        timestamp: params.timestamp,
        removeActiveIndex: true,
      }),
      this.repo.buildReservationEventPutItem({
        reservationId: params.reservation.reservationId,
        eventId: randomUUID(),
        fromStatus: params.reservation.status,
        toStatus: 'PICKED_UP',
        actorId: params.actorId,
        timestamp: params.timestamp,
      }),
    ];
  }

  buildReservationCompletionUpdateItems(params: {
    reservation: ReservationRecord;
    actorId: string;
    timestamp: string;
  }): TransactItem[] {
    return [
      this.repo.buildReservationStatusUpdateItem({
        reservationId: params.reservation.reservationId,
        expectedStatus: 'PICKED_UP',
        nextStatus: 'COMPLETED',
        actorId: params.actorId,
        timestamp: params.timestamp,
      }),
      this.repo.buildReservationEventPutItem({
        reservationId: params.reservation.reservationId,
        eventId: randomUUID(),
        fromStatus: 'PICKED_UP',
        toStatus: 'COMPLETED',
        actorId: params.actorId,
        timestamp: params.timestamp,
      }),
    ];
  }
}
