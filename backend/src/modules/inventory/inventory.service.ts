import { randomUUID } from 'node:crypto';
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { isConditionalCheckFailure } from '../../config/dynamodb';
import type { AuthenticatedUser, ItemType, StockMovementType } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import { decodeCursor, encodeCursor } from '../../utils/pagination';
import { InventoryRepository } from './inventory.repository';
import type {
  AddStockInput,
  CentrePublicDto,
  CentreStockItem,
  StockMovementRecord,
} from './inventory.types';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

export function assertInventoryInvariant(item: CentreStockItem): void {
  const sum = item.available + item.reserved + item.pickedUp + item.delivered;
  if (item.totalReceived !== sum) {
    throw ApiError.internal(
      `Inventory invariant violated for ${item.centerId}/${item.itemType}`,
    );
  }
}

export class InventoryService {
  private readonly repo: InventoryRepository;

  constructor(repo = new InventoryRepository()) {
    this.repo = repo;
  }

  async assertCentreAuthorization(user: AuthenticatedUser, centerId: string): Promise<void> {
    if (user.role === 'ADMIN') {
      return;
    }

    if (user.role !== 'CENTRE_OPERATOR') {
      throw ApiError.forbidden('Only centre operators or administrators can access centre inventory');
    }

    if (user.centerId && user.centerId !== centerId) {
      throw ApiError.forbidden('You are not authorized for this collection centre');
    }

    const centre = await this.repo.getCentreProfile(centerId);
    if (centre) {
      if (centre.status === 'INACTIVE') {
        throw ApiError.forbidden('Collection centre is inactive');
      }
      if (
        centre.operatorUserIds &&
        centre.operatorUserIds.length > 0 &&
        !centre.operatorUserIds.includes(user.userId)
      ) {
        throw ApiError.forbidden('You are not assigned to this collection centre');
      }
    }
  }

  async listCentres(limit: number, cursor?: string): Promise<{
    items: CentrePublicDto[];
    nextCursor?: string;
  }> {
    const startKey = decodeCursor(cursor);
    const result = await this.repo.listCentres(limit, startKey);

    const items: CentrePublicDto[] = result.items.map((centre) => ({
      centerId: centre.centerId,
      name: centre.name,
      location: centre.location,
      latitude: centre.latitude,
      longitude: centre.longitude,
      geohash: centre.geohash,
      status: centre.status,
      updatedAt: centre.updatedAt,
    }));

    return {
      items,
      nextCursor: encodeCursor(result.lastEvaluatedKey),
    };
  }

  async getCentreInventory(
    user: AuthenticatedUser,
    centerId: string,
  ): Promise<{ centerId: string; items: CentreStockItem[] }> {
    await this.assertCentreAuthorization(user, centerId);
    const items = await this.repo.getCentreInventory(centerId);
    for (const item of items) {
      assertInventoryInvariant(item);
    }
    return { centerId, items };
  }

  async getCentreMovements(
    user: AuthenticatedUser,
    centerId: string,
    limit = 50,
  ): Promise<StockMovementRecord[]> {
    await this.assertCentreAuthorization(user, centerId);
    return this.repo.getCentreMovements(centerId, limit);
  }

  prepareStockAdditionItems(params: {
    centerId: string;
    itemType: ItemType;
    quantity: number;
    movementType: StockMovementType;
    sourceType: 'DONATION' | 'ADJUSTMENT';
    sourceId: string;
    actorId: string;
    reason: string;
    timestamp: string;
  }): { transactItems: TransactItem[]; movement: StockMovementRecord } {
    const movementId = randomUUID();
    const transactItems = this.repo.buildStockAdditionTransactItems({
      ...params,
      movementId,
    });

    const movement: StockMovementRecord = {
      movementId,
      centerId: params.centerId,
      itemType: params.itemType,
      quantity: params.quantity,
      movementType: params.movementType,
      sourceId: params.sourceId,
      actorId: params.actorId,
      reason: params.reason,
      createdAt: params.timestamp,
    };

    return { transactItems, movement };
  }

  async addStock(
    user: AuthenticatedUser,
    centerId: string,
    input: AddStockInput,
  ): Promise<{ movement: StockMovementRecord; inventory: CentreStockItem[] }> {
    await this.assertCentreAuthorization(user, centerId);

    const timestamp = new Date().toISOString();
    const movementId = randomUUID();
    const movementType: StockMovementType =
      input.sourceType === 'DONATION' ? 'DONATION_RECEIVED' : 'ADJUSTMENT';

    try {
      await this.repo.executeStockAdditionTransaction({
        centerId,
        itemType: input.itemType,
        quantity: input.quantity,
        movementId,
        movementType,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        actorId: user.userId,
        reason: input.reason,
        timestamp,
      });
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        throw ApiError.conflict(
          `Stock from ${input.sourceType} ${input.sourceId} (${input.itemType}) has already been recorded`,
          'STATE_CONFLICT',
        );
      }
      throw error;
    }

    const inventory = await this.repo.getCentreInventory(centerId);
    for (const item of inventory) {
      assertInventoryInvariant(item);
    }

    return {
      movement: {
        movementId,
        centerId,
        itemType: input.itemType,
        quantity: input.quantity,
        movementType,
        sourceId: input.sourceId,
        actorId: user.userId,
        reason: input.reason,
        createdAt: timestamp,
      },
      inventory,
    };
  }

  private prepareTransition(params: {
    centerId: string;
    itemType: ItemType;
    quantity: number;
    fromField: 'available' | 'reserved' | 'pickedUp';
    toField: 'available' | 'reserved' | 'pickedUp' | 'delivered';
    movementType: StockMovementType;
    sourceId: string;
    actorId: string;
    reason: string;
    timestamp: string;
  }): { transactItems: TransactItem[]; movement: StockMovementRecord } {
    const movementId = randomUUID();
    const transactItems = this.repo.buildStockTransitionTransactItems({
      ...params,
      movementId,
    });
    return {
      transactItems,
      movement: {
        movementId,
        centerId: params.centerId,
        itemType: params.itemType,
        quantity: params.quantity,
        movementType: params.movementType,
        sourceId: params.sourceId,
        actorId: params.actorId,
        reason: params.reason,
        createdAt: params.timestamp,
      },
    };
  }

  prepareStockReservationItems(params: {
    centerId: string;
    itemType: ItemType;
    quantity: number;
    reservationId: string;
    actorId: string;
    reason: string;
    timestamp: string;
  }) {
    return this.prepareTransition({
      centerId: params.centerId,
      itemType: params.itemType,
      quantity: params.quantity,
      fromField: 'available',
      toField: 'reserved',
      movementType: 'RESERVED',
      sourceId: params.reservationId,
      actorId: params.actorId,
      reason: params.reason,
      timestamp: params.timestamp,
    });
  }

  prepareStockReleaseItems(params: {
    centerId: string;
    itemType: ItemType;
    quantity: number;
    reservationId: string;
    actorId: string;
    reason: string;
    timestamp: string;
  }) {
    return this.prepareTransition({
      centerId: params.centerId,
      itemType: params.itemType,
      quantity: params.quantity,
      fromField: 'reserved',
      toField: 'available',
      movementType: 'RETURNED',
      sourceId: params.reservationId,
      actorId: params.actorId,
      reason: params.reason,
      timestamp: params.timestamp,
    });
  }

  prepareStockPickupItems(params: {
    centerId: string;
    itemType: ItemType;
    quantity: number;
    deliveryId: string;
    actorId: string;
    reason: string;
    timestamp: string;
  }) {
    return this.prepareTransition({
      centerId: params.centerId,
      itemType: params.itemType,
      quantity: params.quantity,
      fromField: 'reserved',
      toField: 'pickedUp',
      movementType: 'PICKED_UP',
      sourceId: params.deliveryId,
      actorId: params.actorId,
      reason: params.reason,
      timestamp: params.timestamp,
    });
  }

  prepareStockDeliveryItems(params: {
    centerId: string;
    itemType: ItemType;
    quantity: number;
    deliveryId: string;
    actorId: string;
    reason: string;
    timestamp: string;
  }) {
    return this.prepareTransition({
      centerId: params.centerId,
      itemType: params.itemType,
      quantity: params.quantity,
      fromField: 'pickedUp',
      toField: 'delivered',
      movementType: 'DELIVERED',
      sourceId: params.deliveryId,
      actorId: params.actorId,
      reason: params.reason,
      timestamp: params.timestamp,
    });
  }
}
