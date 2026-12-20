import { randomUUID } from 'node:crypto';
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { isConditionalCheckFailure } from '../../config/dynamodb';
import type { AuthenticatedUser, DonationStatus, ItemType } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import { decodeCursor, encodeCursor } from '../../utils/pagination';
import type { InventoryService } from '../inventory/inventory.service';
import type { StockMovementRecord } from '../inventory/inventory.types';
import { emitRealtime, resourceRooms } from '../realtime/realtime.events';
import { DonationsRepository } from './donations.repository';
import { DonationUploadService, getDonorUploadPrefix } from './uploads.service';
import type {
  CreateDonationInput,
  DonationRecord,
  UpdateDonationStatusInput,
  VerifyDonationInput,
} from './donations.types';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

const ALLOWED_STATUS_TRANSITIONS: Record<DonationStatus, readonly DonationStatus[]> = {
  CREATED: ['PICKUP_SCHEDULED', 'DROPPED_OFF'],
  PICKUP_SCHEDULED: ['COLLECTED', 'DROPPED_OFF'],
  COLLECTED: ['VERIFIED', 'REJECTED'],
  DROPPED_OFF: ['VERIFIED', 'REJECTED'],
  VERIFIED: ['REJECTED'],
  REJECTED: [],
  ADDED_TO_INVENTORY: [],
};

const VERIFIABLE_STATUSES: readonly DonationStatus[] = [
  'CREATED',
  'PICKUP_SCHEDULED',
  'COLLECTED',
  'DROPPED_OFF',
];

export function canTransitionDonation(from: DonationStatus, to: DonationStatus): boolean {
  return ALLOWED_STATUS_TRANSITIONS[from].includes(to);
}

export function canVerifyDonation(status: DonationStatus): boolean {
  return VERIFIABLE_STATUSES.includes(status);
}

function aggregateQuantitiesByItemType(
  items: Array<{ itemType: ItemType; quantity: number }>,
): Map<ItemType, number> {
  const totals = new Map<ItemType, number>();
  for (const item of items) {
    totals.set(item.itemType, (totals.get(item.itemType) ?? 0) + item.quantity);
  }
  return totals;
}

export class DonationsService {
  private readonly repo: DonationsRepository;
  private readonly inventoryService: InventoryService;
  private readonly uploadService: DonationUploadService;

  constructor(
    repo: DonationsRepository,
    inventoryService: InventoryService,
    uploadService = new DonationUploadService(),
  ) {
    this.repo = repo;
    this.inventoryService = inventoryService;
    this.uploadService = uploadService;
  }

  async createDonation(
    user: AuthenticatedUser,
    input: CreateDonationInput,
  ): Promise<DonationRecord> {
    if (user.role !== 'DONOR') {
      throw ApiError.forbidden('Only donors can create donations');
    }

    if (!input.photos?.length) throw ApiError.badRequest('Attach at least one donation photo');
    const expectedPrefix = getDonorUploadPrefix(user.userId);
    const attachedKeys = input.photos.map(({ objectKey }) => objectKey);
    if (attachedKeys.some((key) => key.includes('..') || !key.startsWith(expectedPrefix))) {
      throw ApiError.forbidden('Donation photo objectKey must belong to the authenticated donor');
    }
    await this.uploadService.markObjectsAttached(attachedKeys);

    const now = new Date().toISOString();
    const donationId = randomUUID();
    const eventId = randomUUID();

    const record: DonationRecord = {
      donationId,
      donorId: user.userId,
      items: input.items,
      fulfilmentMethod: input.fulfilmentMethod,
      ...(input.pickupLocation ? { pickupLocation: input.pickupLocation } : {}),
      ...(input.pickupLocation && input.pickupLabel ? { pickupLabel: input.pickupLabel } : {}),
      photos: input.photos,
      photoOverviewLanguage: input.photoOverviewLanguage ?? 'en',
      ...(input.notes ? { notes: input.notes } : {}),
      status: 'CREATED',
      createdAt: now,
      updatedAt: now,
    };

    try {
      await this.repo.createDonation(record, eventId, user.userId);
    } catch (error) {
      if (attachedKeys.length > 0) {
        await this.uploadService.restorePendingTags(attachedKeys);
      }
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict('Donation identifier already exists', 'CONFLICT');
      }
      throw error;
    }

    await emitRealtime('donation.created', ['admins'], { donationId, status: record.status });

    return record;
  }

  async listMyDonations(
    user: AuthenticatedUser,
    limit: number,
    cursor?: string,
  ): Promise<{ items: DonationRecord[]; nextCursor?: string }> {
    if (user.role !== 'DONOR') {
      throw ApiError.forbidden('Only donors can list their own donations');
    }

    const startKey = decodeCursor(cursor);
    const result = await this.repo.listDonationsByDonor(user.userId, limit, startKey);

    return {
      items: result.items,
      nextCursor: encodeCursor(result.lastEvaluatedKey),
    };
  }

  async getDonationById(user: AuthenticatedUser, donationId: string): Promise<DonationRecord> {
    const donation = await this.repo.getDonationById(donationId);
    if (!donation) {
      throw ApiError.notFound('Donation not found');
    }

    if (user.role === 'ADMIN') {
      return donation;
    }

    if (user.role === 'DONOR') {
      if (donation.donorId !== user.userId) {
        throw ApiError.forbidden('You do not have permission to view this donation');
      }
      return donation;
    }

    if (user.role === 'CENTRE_OPERATOR') {
      if (donation.centerId && user.centerId && donation.centerId !== user.centerId) {
        throw ApiError.forbidden('You do not have permission to view this donation');
      }
      return donation;
    }

    throw ApiError.forbidden('You do not have permission to view this donation');
  }

  async getStaffPhotoOverview(user: AuthenticatedUser, donationId: string) {
    if (user.role !== 'ADMIN' && user.role !== 'CENTRE_OPERATOR') {
      throw ApiError.forbidden('Only staff can view donation condition overviews');
    }
    const donation = await this.getDonationById(user, donationId);
    this.assertPhotoAccess(user, donation);
    return (await this.repo.getPhotoOverview(donationId)) ?? donation.photoOverview ?? null;
  }

  private assertPhotoAccess(user: AuthenticatedUser, donation: DonationRecord) {
    if (user.role === 'CENTRE_OPERATOR' && (!user.centerId || (donation.centerId && donation.centerId !== user.centerId))) {
      throw ApiError.forbidden('You do not have permission to view these donation photos');
    }
  }

  async getPhotoLinks(user: AuthenticatedUser, donationId: string) {
    const donation = await this.getDonationById(user, donationId);
    this.assertPhotoAccess(user, donation);
    return Promise.all((donation.photos ?? []).map(({ objectKey }) => this.uploadService.createReadLink(objectKey)));
  }

  async updateDonationStatus(
    user: AuthenticatedUser,
    donationId: string,
    input: UpdateDonationStatusInput,
  ): Promise<DonationRecord> {
    const donation = await this.repo.getDonationById(donationId);
    if (!donation) {
      throw ApiError.notFound('Donation not found');
    }

    if (!canTransitionDonation(donation.status, input.status)) {
      throw ApiError.conflict(
        `Cannot transition donation from ${donation.status} to ${input.status}`,
        'STATE_CONFLICT',
      );
    }

    if (user.role === 'DONOR') {
      if (donation.donorId !== user.userId || input.status !== 'DROPPED_OFF') {
        throw ApiError.forbidden('Donors may only mark their own donation as DROPPED_OFF');
      }
    } else if (user.role === 'VOLUNTEER') {
      if (donation.status !== 'PICKUP_SCHEDULED' || input.status !== 'COLLECTED') {
        throw ApiError.forbidden('Volunteers may only mark PICKUP_SCHEDULED donations as COLLECTED');
      }
    } else if (user.role === 'CENTRE_OPERATOR') {
      const targetCenter = input.centerId ?? donation.centerId;
      if (targetCenter) {
        await this.inventoryService.assertCentreAuthorization(user, targetCenter);
      }
    } else if (user.role !== 'ADMIN') {
      throw ApiError.forbidden('You do not have permission to update donation status');
    }

    const now = new Date().toISOString();
    const eventId = randomUUID();

    try {
      await this.repo.transitionStatus({
        donationId,
        expectedStatus: donation.status,
        nextStatus: input.status,
        actorId: user.userId,
        eventId,
        timestamp: now,
        centerId: input.centerId,
        reason: input.reason,
      });
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          'Donation status was modified concurrently; please retry',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    await emitRealtime('donation.updated', resourceRooms({ centerId: input.centerId ?? donation.centerId }), {
      donationId, status: input.status,
    });

    return {
      ...donation,
      status: input.status,
      ...(input.centerId ? { centerId: input.centerId } : {}),
      updatedAt: now,
    };
  }

  async verifyDonation(
    user: AuthenticatedUser,
    donationId: string,
    input: VerifyDonationInput,
  ): Promise<{ donation: DonationRecord; movements: StockMovementRecord[] }> {
    await this.inventoryService.assertCentreAuthorization(user, input.centerId);

    const donation = await this.repo.getDonationById(donationId);
    if (!donation) {
      throw ApiError.notFound('Donation not found');
    }

    if (!canVerifyDonation(donation.status)) {
      throw ApiError.conflict(
        `Donation in status ${donation.status} cannot be verified`,
        'STATE_CONFLICT',
      );
    }

    const submittedTotals = aggregateQuantitiesByItemType(donation.items);
    const acceptedTotals = aggregateQuantitiesByItemType(input.acceptedItems);
    const rejectedTotals = aggregateQuantitiesByItemType(input.rejectedItems);

    for (const itemType of acceptedTotals.keys()) {
      if (!submittedTotals.has(itemType)) {
        throw ApiError.validationError(
          `Accepted item type ${itemType} was not part of the submitted donation`,
        );
      }
    }

    for (const itemType of rejectedTotals.keys()) {
      if (!submittedTotals.has(itemType)) {
        throw ApiError.validationError(
          `Rejected item type ${itemType} was not part of the submitted donation`,
        );
      }
    }

    for (const [itemType, submittedQty] of submittedTotals.entries()) {
      const acceptedQty = acceptedTotals.get(itemType) ?? 0;
      const rejectedQty = rejectedTotals.get(itemType) ?? 0;
      if (acceptedQty + rejectedQty !== submittedQty) {
        throw ApiError.validationError(
          `For ${itemType}, accepted (${acceptedQty}) + rejected (${rejectedQty}) must equal submitted (${submittedQty})`,
        );
      }
    }

    const now = new Date().toISOString();
    const eventId = randomUUID();
    const totalAccepted = Array.from(acceptedTotals.values()).reduce((sum, q) => sum + q, 0);
    const nextStatus: 'ADDED_TO_INVENTORY' | 'REJECTED' =
      totalAccepted > 0 ? 'ADDED_TO_INVENTORY' : 'REJECTED';

    const extraTransactItems: TransactItem[] = [];
    const movements: StockMovementRecord[] = [];

    if (totalAccepted > 0) {
      for (const [itemType, quantity] of acceptedTotals.entries()) {
        if (quantity <= 0) continue;
        const prepared = this.inventoryService.prepareStockAdditionItems({
          centerId: input.centerId,
          itemType,
          quantity,
          movementType: 'DONATION_RECEIVED',
          sourceType: 'DONATION',
          sourceId: donationId,
          actorId: user.userId,
          reason: input.verificationNotes ?? `Verified donation ${donationId}`,
          timestamp: now,
        });
        extraTransactItems.push(...prepared.transactItems);
        movements.push(prepared.movement);
      }
    }

    try {
      await this.repo.executeVerificationTransaction({
        donationId,
        expectedStatus: donation.status,
        nextStatus,
        centerId: input.centerId,
        verifiedBy: user.userId,
        timestamp: now,
        eventId,
        acceptedItems: input.acceptedItems,
        rejectedItems: input.rejectedItems,
        verificationNotes: input.verificationNotes,
        extraTransactItems,
      });
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          'Donation has already been verified or modified concurrently',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    await emitRealtime('donation.updated', resourceRooms({ centerId: input.centerId }), {
      donationId, status: nextStatus,
    });
    if (totalAccepted > 0) {
      await emitRealtime('inventory.updated', resourceRooms({ centerId: input.centerId }), {
        centerId: input.centerId, itemTypes: [...acceptedTotals.keys()],
      });
    }

    const updatedDonation: DonationRecord = {
      ...donation,
      status: nextStatus,
      centerId: input.centerId,
      verifiedBy: user.userId,
      verifiedAt: now,
      acceptedItems: input.acceptedItems,
      rejectedItems: input.rejectedItems,
      ...(input.verificationNotes !== undefined
        ? { verificationNotes: input.verificationNotes }
        : {}),
      updatedAt: now,
    };

    return {
      donation: updatedDonation,
      movements,
    };
  }
}
