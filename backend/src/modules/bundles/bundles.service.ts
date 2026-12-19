import { randomBytes, randomUUID } from 'node:crypto';
import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { isConditionalCheckFailure } from '../../config/dynamodb';
import type { AuthenticatedUser } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import { decodeCursor, encodeCursor } from '../../utils/pagination';
import type { DonationsService } from '../donations/donations.service';
import type { InventoryService } from '../inventory/inventory.service';
import { BundlesRepository } from './bundles.repository';
import { emitRealtime, resourceRooms } from '../realtime/realtime.events';
import type { BundleRecord, CreateBundleInput } from './bundles.types';

/**
 * Generates a 192-bit opaque, URL-safe token containing zero user, centre, or shelter PII.
 */
export function generateOpaqueQrTokenId(): string {
  return `brq_${randomBytes(24).toString('base64url')}`;
}

function getCancellationReasons(error: unknown): Array<{ Code?: string }> | undefined {
  if (error instanceof TransactionCanceledException) {
    return error.CancellationReasons;
  }
  if (typeof error === 'object' && error !== null && 'CancellationReasons' in error) {
    const reasons = (error as { CancellationReasons?: unknown }).CancellationReasons;
    if (Array.isArray(reasons)) {
      return reasons as Array<{ Code?: string }>;
    }
  }
  return undefined;
}

export class BundlesService {
  private readonly repo: BundlesRepository;
  private readonly inventoryService: InventoryService;
  private readonly donationsService?: DonationsService;

  constructor(
    repo: BundlesRepository,
    inventoryService: InventoryService,
    donationsService?: DonationsService,
  ) {
    this.repo = repo;
    this.inventoryService = inventoryService;
    this.donationsService = donationsService;
  }

  async createBundle(
    user: AuthenticatedUser,
    input: CreateBundleInput,
  ): Promise<BundleRecord> {
    await this.inventoryService.assertCentreAuthorization(user, input.centerId);

    const centre = await this.inventoryService.getCentreProfile(input.centerId);
    if (!centre) {
      throw ApiError.notFound('Collection centre not found');
    }

    const stock = await this.inventoryService.getCentreStockItem(input.centerId, input.itemType);
    const currentBundled = stock?.bundledQuantity ?? 0;
    if (!stock || stock.available - currentBundled < input.quantity) {
      throw ApiError.conflict(
        `Insufficient unbundled ${input.itemType} stock at centre ${input.centerId}`,
        'INSUFFICIENT_INVENTORY',
      );
    }

    if (input.donationId && this.donationsService) {
      const donation = await this.donationsService.getDonationById(user, input.donationId);
      if (donation.status !== 'ADDED_TO_INVENTORY') {
        throw ApiError.conflict(
          `Donation ${input.donationId} must be ADDED_TO_INVENTORY before linking to a bundle`,
          'STATE_CONFLICT',
        );
      }
      if (donation.centerId !== input.centerId) {
        throw ApiError.conflict(
          'Referenced donation belongs to a different collection centre',
          'STATE_CONFLICT',
        );
      }
      const eligibleItems =
        donation.acceptedItems && donation.acceptedItems.length > 0
          ? donation.acceptedItems
          : donation.items;
      const eligibleQty = eligibleItems
        .filter((item) => item.itemType === input.itemType)
        .reduce((sum, item) => sum + item.quantity, 0);
      if (eligibleQty === 0) {
        throw ApiError.validationError(
          `Referenced donation has no verified ${input.itemType} items`,
        );
      }
      if (input.quantity > eligibleQty) {
        throw ApiError.validationError(
          `Bundle quantity (${input.quantity}) exceeds verified ${input.itemType} quantity (${eligibleQty}) on donation ${input.donationId}`,
        );
      }
    }

    const now = new Date().toISOString();
    const bundle: BundleRecord = {
      bundleId: randomUUID(),
      centerId: input.centerId,
      ...(input.donationId ? { donationId: input.donationId } : {}),
      itemType: input.itemType,
      quantity: input.quantity,
      status: 'AVAILABLE',
      qrTokenId: generateOpaqueQrTokenId(),
      createdAt: now,
      updatedAt: now,
    };

    try {
      await this.repo.createBundle(bundle, user.userId, stock.available);
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        const reasons = getCancellationReasons(error);
        if (reasons?.[0]?.Code === 'ConditionalCheckFailed') {
          throw ApiError.forbidden('Collection centre is inactive or unavailable');
        }
        if (reasons?.[1]?.Code === 'ConditionalCheckFailed') {
          throw ApiError.conflict(
            `Insufficient unbundled ${input.itemType} stock at centre ${input.centerId}`,
            'INSUFFICIENT_INVENTORY',
          );
        }
        if (reasons?.[4]?.Code === 'ConditionalCheckFailed') {
          throw ApiError.conflict(
            'Referenced donation is no longer eligible for bundling',
            'STATE_CONFLICT',
          );
        }
        throw ApiError.conflict(
          'Bundle identifier or QR token collision; please retry',
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    await emitRealtime('inventory.updated', resourceRooms({ centerId: input.centerId }), {
      centerId: input.centerId, itemType: input.itemType,
    });

    return bundle;
  }

  async listCentreBundles(
    user: AuthenticatedUser,
    centerId: string,
    limit: number,
    cursor?: string,
  ): Promise<{ items: BundleRecord[]; nextCursor?: string }> {
    await this.inventoryService.assertCentreAuthorization(user, centerId);

    const centre = await this.inventoryService.getCentreProfile(centerId);
    if (!centre) {
      throw ApiError.notFound('Collection centre not found');
    }

    const startKey = decodeCursor(cursor);
    if (startKey) {
      const expectedGsi1Pk = `CENTER#${centerId}#BUNDLES`;
      if (
        startKey.GSI1PK !== expectedGsi1Pk ||
        typeof startKey.PK !== 'string' ||
        typeof startKey.SK !== 'string' ||
        typeof startKey.GSI1SK !== 'string'
      ) {
        throw ApiError.badRequest('Invalid pagination cursor');
      }
    }

    const result = await this.repo.listBundlesByCentre(centerId, limit, startKey);

    return {
      items: result.items,
      nextCursor: encodeCursor(result.lastEvaluatedKey),
    };
  }
}
