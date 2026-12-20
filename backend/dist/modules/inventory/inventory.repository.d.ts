import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DynamoRepository } from '../../config/dynamodb';
import type { ItemType, StockMovementType } from '../../types/common.types';
import type { CentreProfile, CentreStockItem, StockMovementRecord } from './inventory.types';
type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];
export interface StockAdditionTransactionParams {
    centerId: string;
    itemType: ItemType;
    quantity: number;
    movementId: string;
    movementType: StockMovementType;
    sourceType: 'DONATION' | 'ADJUSTMENT';
    sourceId: string;
    actorId: string;
    reason: string;
    timestamp: string;
}
export declare class InventoryRepository {
    private readonly db;
    constructor(db?: DynamoRepository);
    getCentreProfile(centerId: string): Promise<CentreProfile | null>;
    listCentres(limit: number, exclusiveStartKey?: Record<string, unknown>): Promise<{
        items: CentreProfile[];
        lastEvaluatedKey: Record<string, unknown> | undefined;
    }>;
    getCentreInventory(centerId: string): Promise<CentreStockItem[]>;
    getCentreMovements(centerId: string, limit?: number): Promise<StockMovementRecord[]>;
    buildStockAdditionTransactItems(params: StockAdditionTransactionParams): TransactItem[];
    executeStockAdditionTransaction(params: StockAdditionTransactionParams): Promise<void>;
    buildStockTransitionTransactItems(params: {
        centerId: string;
        itemType: ItemType;
        quantity: number;
        fromField: 'available' | 'reserved' | 'pickedUp';
        toField: 'available' | 'reserved' | 'pickedUp' | 'delivered';
        movementId: string;
        movementType: StockMovementType;
        sourceId: string;
        actorId: string;
        reason: string;
        timestamp: string;
    }): TransactItem[];
}
export {};
