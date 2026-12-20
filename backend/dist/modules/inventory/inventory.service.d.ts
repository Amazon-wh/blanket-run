import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import type { AuthenticatedUser, ItemType, StockMovementType } from '../../types/common.types';
import { InventoryRepository } from './inventory.repository';
import type { AddStockInput, CentrePublicDto, CentreStockItem, StockMovementRecord } from './inventory.types';
type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];
export declare function assertInventoryInvariant(item: CentreStockItem): void;
export declare class InventoryService {
    private readonly repo;
    constructor(repo?: InventoryRepository);
    assertCentreAuthorization(user: AuthenticatedUser, centerId: string): Promise<void>;
    listCentres(limit: number, cursor?: string): Promise<{
        items: CentrePublicDto[];
        nextCursor?: string;
    }>;
    getCentreInventory(user: AuthenticatedUser, centerId: string): Promise<{
        centerId: string;
        items: CentreStockItem[];
    }>;
    getCentreMovements(user: AuthenticatedUser, centerId: string, limit?: number): Promise<StockMovementRecord[]>;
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
    }): {
        transactItems: TransactItem[];
        movement: StockMovementRecord;
    };
    addStock(user: AuthenticatedUser, centerId: string, input: AddStockInput): Promise<{
        movement: StockMovementRecord;
        inventory: CentreStockItem[];
    }>;
    private prepareTransition;
    prepareStockReservationItems(params: {
        centerId: string;
        itemType: ItemType;
        quantity: number;
        reservationId: string;
        actorId: string;
        reason: string;
        timestamp: string;
    }): {
        transactItems: TransactItem[];
        movement: StockMovementRecord;
    };
    prepareStockReleaseItems(params: {
        centerId: string;
        itemType: ItemType;
        quantity: number;
        reservationId: string;
        actorId: string;
        reason: string;
        timestamp: string;
    }): {
        transactItems: TransactItem[];
        movement: StockMovementRecord;
    };
    prepareStockPickupItems(params: {
        centerId: string;
        itemType: ItemType;
        quantity: number;
        deliveryId: string;
        actorId: string;
        reason: string;
        timestamp: string;
    }): {
        transactItems: TransactItem[];
        movement: StockMovementRecord;
    };
    prepareStockDeliveryItems(params: {
        centerId: string;
        itemType: ItemType;
        quantity: number;
        deliveryId: string;
        actorId: string;
        reason: string;
        timestamp: string;
    }): {
        transactItems: TransactItem[];
        movement: StockMovementRecord;
    };
}
export {};
