import { randomUUID } from 'node:crypto';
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
import type { ReservationService } from '../reservations/reservation.service';
import type { SheltersService } from '../shelters/shelters.service';
import { DeliveryRepository } from './delivery.repository';
import type {
  CompleteDeliveryInput,
  DeliveryRecord,
  PickupDeliveryInput,
} from './delivery.types';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

export class DeliveryService {
  private readonly repo: DeliveryRepository;
  private readonly reservationService: ReservationService;
  private readonly inventoryService: InventoryService;
  private readonly sheltersService: SheltersService;
  private readonly bundlePort: BundleVerificationPort;

  constructor(deps: {
    repo: DeliveryRepository;
    reservationService: ReservationService;
    inventoryService: InventoryService;
    sheltersService: SheltersService;
    bundlePort: BundleVerificationPort;
  }) {
    this.repo = deps.repo;
    this.reservationService = deps.reservationService;
    this.inventoryService = deps.inventoryService;
    this.sheltersService = deps.sheltersService;
    this.bundlePort = deps.bundlePort;
  }

  async pickupDelivery(
    user: AuthenticatedUser,
    deliveryId: string,
    input: PickupDeliveryInput,
  ): Promise<DeliveryRecord> {
    if (user.role !== 'VOLUNTEER') {
      throw ApiError.forbidden('Only the assigned volunteer can confirm pickup');
    }

    const delivery = await this.repo.getDeliveryById(deliveryId);
    if (!delivery) {
      throw ApiError.notFound('Delivery not found', 'DELIVERY_NOT_FOUND');
    }

    if (delivery.volunteerId !== user.userId) {
      throw ApiError.forbidden('You are not the volunteer assigned to this delivery');
    }

    if (
      delivery.status === 'IN_TRANSIT' ||
      delivery.status === 'DELIVERED' ||
      delivery.status === 'PARTIALLY_DELIVERED'
    ) {
      throw ApiError.conflict('Delivery has already been picked up', 'ALREADY_SCANNED');
    }

    if (delivery.status !== 'ASSIGNED' && delivery.status !== 'PICKUP_PENDING') {
      throw ApiError.conflict(
        `Delivery in status ${delivery.status} cannot be picked up`,
        'STATE_CONFLICT',
      );
    }

    const reservation = await this.reservationService.getReservationForDelivery(
      delivery.reservationId,
    );
    if (!reservation) {
      throw ApiError.notFound('Linked reservation not found', 'RESERVATION_NOT_FOUND');
    }

    if (reservation.status === 'PICKED_UP' || reservation.status === 'COMPLETED') {
      throw ApiError.conflict('Reservation has already been picked up', 'ALREADY_SCANNED');
    }

    if (reservation.status !== 'ACTIVE' && reservation.status !== 'CONFIRMED') {
      throw ApiError.conflict(
        `Reservation in status ${reservation.status} cannot be picked up`,
        'STATE_CONFLICT',
      );
    }

    if (
      reservation.status === 'ACTIVE' &&
      Date.parse(reservation.expiresAt) <= Date.now()
    ) {
      throw ApiError.conflict(
        'Reservation has expired and cannot be picked up',
        'STATE_CONFLICT',
      );
    }

    if (delivery.bundleId) {
      if (!input.qrTokenId) {
        throw ApiError.invalidRequest('qrTokenId is required to pick up a bundled delivery');
      }
      await this.bundlePort.verifyQrToken({
        bundleId: delivery.bundleId,
        qrTokenId: input.qrTokenId,
        expectedCenterId: delivery.centerId,
        expectedStatus: 'RESERVED',
      });
    }

    const now = new Date().toISOString();
    const stockPickup = this.inventoryService.prepareStockPickupItems({
      centerId: delivery.centerId,
      itemType: delivery.itemType,
      quantity: delivery.quantity,
      deliveryId,
      actorId: user.userId,
      reason: `Picked up for delivery ${deliveryId}`,
      timestamp: now,
    });

    const transactItems: TransactItem[] = [
      // Index 0: Delivery update
      this.repo.buildDeliveryPickupUpdateItem({
        deliveryId,
        expectedStatus: delivery.status,
        volunteerId: user.userId,
        qrTokenId: input.qrTokenId,
        timestamp: now,
      }),
      // Index 1: Delivery event
      this.repo.buildDeliveryEventPutItem({
        deliveryId,
        eventId: randomUUID(),
        fromStatus: delivery.status,
        toStatus: 'IN_TRANSIT',
        actorId: user.userId,
        timestamp: now,
      }),
      // Index 2: Reservation update, Index 3: Reservation event
      ...this.reservationService.buildReservationPickupUpdateItems({
        reservation,
        actorId: user.userId,
        timestamp: now,
      }),
      // Index 4: Stock update (reserved -> pickedUp), Index 5: Stock movement
      ...stockPickup.transactItems,
    ];

    const bundleIndex = delivery.bundleId ? transactItems.length : -1;
    if (delivery.bundleId) {
      transactItems.push(
        this.bundlePort.buildBundleStatusUpdateItem({
          bundleId: delivery.bundleId,
          expectedStatus: 'RESERVED',
          nextStatus: 'PICKED_UP',
          custodyVolunteerId: user.userId,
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
          throw ApiError.conflict('Delivery has already been picked up', 'ALREADY_SCANNED');
        }
        if (bundleIndex >= 0 && isConditionalFailureReason(reasons, bundleIndex)) {
          throw ApiError.conflict('Bundle QR code has already been scanned', 'ALREADY_SCANNED');
        }
        if (isConditionalFailureReason(reasons, 2)) {
          throw ApiError.conflict(
            'Reservation was expired, cancelled, or picked up concurrently',
            'STATE_CONFLICT',
          );
        }
        throw ApiError.conflict(
          'Pickup could not be completed due to a concurrent state conflict',
          'STATE_CONFLICT',
        );
      }
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          'Pickup could not be completed due to a concurrent state conflict',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    return {
      ...delivery,
      status: 'IN_TRANSIT',
      custodyVolunteerId: user.userId,
      pickedUpBy: user.userId,
      pickedUpAt: now,
      ...(input.qrTokenId ? { scannedQrTokenId: input.qrTokenId } : {}),
      updatedAt: now,
    };
  }

  async completeDelivery(
    user: AuthenticatedUser,
    deliveryId: string,
    input: CompleteDeliveryInput,
  ): Promise<DeliveryRecord> {
    if (user.role !== 'SHELTER_OPERATOR' && user.role !== 'ADMIN') {
      throw ApiError.forbidden(
        'Only the destination shelter operator or an admin can confirm delivery receipt',
      );
    }

    const delivery = await this.repo.getDeliveryById(deliveryId);
    if (!delivery) {
      throw ApiError.notFound('Delivery not found', 'DELIVERY_NOT_FOUND');
    }

    const shelter = await this.sheltersService.getShelterForDispatch(delivery.shelterId);
    if (!shelter) {
      throw ApiError.notFound('Destination shelter not found');
    }

    if (user.role === 'SHELTER_OPERATOR' && shelter.operatorUserId !== user.userId) {
      throw ApiError.forbidden(
        'You are not authorized to confirm deliveries for this shelter',
      );
    }

    if (delivery.status !== 'IN_TRANSIT') {
      throw ApiError.conflict(
        `Delivery in status ${delivery.status} cannot be completed`,
        'STATE_CONFLICT',
      );
    }

    if (input.receivedQuantity > delivery.quantity) {
      throw ApiError.validationError(
        `receivedQuantity (${input.receivedQuantity}) cannot exceed picked-up quantity (${delivery.quantity})`,
      );
    }

    const reservation = await this.reservationService.getReservationForDelivery(
      delivery.reservationId,
    );
    if (!reservation) {
      throw ApiError.notFound('Linked reservation not found', 'RESERVATION_NOT_FOUND');
    }

    const remainingQuantity = delivery.quantity - input.receivedQuantity;
    const nextStatus: 'DELIVERED' | 'PARTIALLY_DELIVERED' | 'EXCEPTION' =
      input.receivedQuantity === delivery.quantity
        ? 'DELIVERED'
        : input.receivedQuantity > 0
          ? 'PARTIALLY_DELIVERED'
          : 'EXCEPTION';

    const now = new Date().toISOString();
    const transactItems: TransactItem[] = [
      this.repo.buildDeliveryCompletionUpdateItem({
        deliveryId,
        nextStatus,
        deliveredQuantity: input.receivedQuantity,
        remainingQuantity,
        confirmedBy: user.userId,
        notes: input.notes,
        timestamp: now,
      }),
      this.repo.buildDeliveryEventPutItem({
        deliveryId,
        eventId: randomUUID(),
        fromStatus: 'IN_TRANSIT',
        toStatus: nextStatus,
        actorId: user.userId,
        notes: input.notes,
        timestamp: now,
      }),
      ...this.reservationService.buildReservationCompletionUpdateItems({
        reservation,
        actorId: user.userId,
        timestamp: now,
      }),
    ];

    if (input.receivedQuantity > 0) {
      const stockDelivery = this.inventoryService.prepareStockDeliveryItems({
        centerId: delivery.centerId,
        itemType: delivery.itemType,
        quantity: input.receivedQuantity,
        deliveryId,
        actorId: user.userId,
        reason: input.notes ?? `Confirmed delivery ${deliveryId}`,
        timestamp: now,
      });
      transactItems.push(...stockDelivery.transactItems);
    }

    const shelterRequest = await this.sheltersService.getRequestForAllocation(
      delivery.requestId,
    );
    if (shelterRequest && shelterRequest.status !== 'CANCELLED' && shelterRequest.status !== 'FULFILLED') {
      const reqUpdate = this.sheltersService.prepareRequestDeliveryCompletionItem({
        request: shelterRequest,
        itemType: delivery.itemType,
        pickedUpQuantity: delivery.quantity,
        receivedQuantity: input.receivedQuantity,
        timestamp: now,
      });
      transactItems.push(reqUpdate.transactItem);
    }

    if (delivery.bundleId) {
      transactItems.push(
        this.bundlePort.buildBundleStatusUpdateItem({
          bundleId: delivery.bundleId,
          expectedStatus: 'PICKED_UP',
          nextStatus: nextStatus === 'DELIVERED' ? 'DELIVERED' : 'EXCEPTION',
          timestamp: now,
        }),
      );
    }

    try {
      await this.repo.executeTransaction(transactItems);
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          'Delivery was already completed or modified concurrently',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    return {
      ...delivery,
      status: nextStatus,
      deliveredQuantity: input.receivedQuantity,
      remainingQuantity,
      deliveredAt: now,
      confirmedBy: user.userId,
      ...(input.notes !== undefined ? { completionNotes: input.notes } : {}),
      updatedAt: now,
    };
  }
}
