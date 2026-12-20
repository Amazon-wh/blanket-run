import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DYNAMODB_INDEXES, DynamoRepository, KeyBuilder } from '../../config/dynamodb';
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

export class InventoryRepository {
  private readonly db: DynamoRepository;

  constructor(db = new DynamoRepository()) {
    this.db = db;
  }

  async getCentreProfile(centerId: string): Promise<CentreProfile | null> {
    const item = await this.db.getItem<Record<string, unknown>>(KeyBuilder.centre(centerId));
    if (!item) {
      return null;
    }
    return {
      centerId: String(item.centerId ?? centerId),
      name: String(item.name ?? ''),
      location: String(item.location ?? ''),
      latitude: Number(item.latitude ?? 0),
      longitude: Number(item.longitude ?? 0),
      geohash: String(item.geohash ?? ''),
      status: (item.status as 'ACTIVE' | 'INACTIVE') ?? 'ACTIVE',
      operatorUserIds: Array.isArray(item.operatorUserIds)
        ? item.operatorUserIds.filter((v): v is string => typeof v === 'string')
        : typeof item.operatorUserId === 'string'
          ? [item.operatorUserId]
          : undefined,
      updatedAt: String(item.updatedAt ?? ''),
    };
  }

  async listCentres(limit: number, exclusiveStartKey?: Record<string, unknown>) {
    const result = await this.db.queryItems<Record<string, unknown>>({
      IndexName: DYNAMODB_INDEXES.GSI1.name,
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: {
        ':pk': 'CENTER#ACTIVE',
      },
      Limit: limit,
      ExclusiveStartKey: exclusiveStartKey,
    });

    const items: CentreProfile[] = result.items.map((item) => ({
      centerId: String(item.centerId ?? ''),
      name: String(item.name ?? ''),
      location: String(item.location ?? ''),
      latitude: Number(item.latitude ?? 0),
      longitude: Number(item.longitude ?? 0),
      geohash: String(item.geohash ?? ''),
      status: (item.status as 'ACTIVE' | 'INACTIVE') ?? 'ACTIVE',
      updatedAt: String(item.updatedAt ?? ''),
    }));

    return {
      items,
      lastEvaluatedKey: result.lastEvaluatedKey,
    };
  }

  async getCentreInventory(centerId: string): Promise<CentreStockItem[]> {
    const result = await this.db.queryItems<Record<string, unknown>>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': `CENTER#${centerId}`,
        ':skPrefix': 'STOCK#',
      },
    });

    return result.items.map((item) => ({
      centerId: String(item.centerId ?? centerId),
      itemType: item.itemType as ItemType,
      totalReceived: Number(item.totalReceived ?? 0),
      available: Number(item.available ?? 0),
      reserved: Number(item.reserved ?? 0),
      pickedUp: Number(item.pickedUp ?? 0),
      delivered: Number(item.delivered ?? 0),
      updatedAt: String(item.updatedAt ?? ''),
    }));
  }

  async getCentreMovements(centerId: string, limit = 50): Promise<StockMovementRecord[]> {
    const result = await this.db.queryItems<Record<string, unknown>>({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: {
        ':pk': `CENTER#${centerId}`,
        ':skPrefix': 'MOVEMENT#',
      },
      ScanIndexForward: false,
      Limit: limit,
    });

    return result.items.map((item) => ({
      movementId: String(item.movementId ?? ''),
      centerId: String(item.centerId ?? centerId),
      itemType: item.itemType as ItemType,
      quantity: Number(item.quantity ?? 0),
      movementType: item.movementType as StockMovementType,
      sourceId: String(item.sourceId ?? ''),
      actorId: String(item.actorId ?? ''),
      reason: String(item.reason ?? ''),
      createdAt: String(item.createdAt ?? ''),
    }));
  }

  buildStockAdditionTransactItems(params: StockAdditionTransactionParams): TransactItem[] {
    const tableName = this.db.getTableName();
    const stockKey = KeyBuilder.centreStock(params.centerId, params.itemType);
    const movementKey = KeyBuilder.stockMovement(
      params.centerId,
      params.timestamp,
      params.movementId,
    );
    const guardKey = KeyBuilder.stockSourceGuard(
      params.centerId,
      params.sourceType,
      params.sourceId,
      params.itemType,
    );

    return [
      {
        Put: {
          TableName: tableName,
          Item: {
            ...guardKey,
            entityType: 'STOCK_SOURCE_GUARD',
            centerId: params.centerId,
            sourceType: params.sourceType,
            sourceId: params.sourceId,
            itemType: params.itemType,
            createdAt: params.timestamp,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      {
        Update: {
          TableName: tableName,
          Key: stockKey,
          UpdateExpression:
            'SET entityType = if_not_exists(entityType, :entityType), ' +
            'centerId = if_not_exists(centerId, :centerId), ' +
            'itemType = if_not_exists(itemType, :itemType), ' +
            'totalReceived = if_not_exists(totalReceived, :zero) + :q, ' +
            'available = if_not_exists(available, :zero) + :q, ' +
            'reserved = if_not_exists(reserved, :zero), ' +
            'pickedUp = if_not_exists(pickedUp, :zero), ' +
            'delivered = if_not_exists(delivered, :zero), ' +
            'updatedAt = :now',
          ExpressionAttributeValues: {
            ':entityType': 'CENTER_STOCK',
            ':centerId': params.centerId,
            ':itemType': params.itemType,
            ':zero': 0,
            ':q': params.quantity,
            ':now': params.timestamp,
          },
        },
      },
      {
        Put: {
          TableName: tableName,
          Item: {
            ...movementKey,
            entityType: 'STOCK_MOVEMENT',
            movementId: params.movementId,
            centerId: params.centerId,
            itemType: params.itemType,
            quantity: params.quantity,
            movementType: params.movementType,
            sourceId: params.sourceId,
            actorId: params.actorId,
            reason: params.reason,
            createdAt: params.timestamp,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];
  }

  async executeStockAdditionTransaction(params: StockAdditionTransactionParams): Promise<void> {
    const items = this.buildStockAdditionTransactItems(params);
    await this.db.transactWrite(items);
  }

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
  }): TransactItem[] {
    const tableName = this.db.getTableName();
    const stockKey = KeyBuilder.centreStock(params.centerId, params.itemType);
    const movementKey = KeyBuilder.stockMovement(
      params.centerId,
      params.timestamp,
      params.movementId,
    );

    return [
      {
        Update: {
          TableName: tableName,
          Key: stockKey,
          UpdateExpression: `SET ${params.fromField} = ${params.fromField} - :q, ${params.toField} = ${params.toField} + :q, updatedAt = :now`,
          ConditionExpression: `attribute_exists(PK) AND ${params.fromField} >= :q`,
          ExpressionAttributeValues: {
            ':q': params.quantity,
            ':now': params.timestamp,
          },
        },
      },
      {
        Put: {
          TableName: tableName,
          Item: {
            ...movementKey,
            entityType: 'STOCK_MOVEMENT',
            movementId: params.movementId,
            centerId: params.centerId,
            itemType: params.itemType,
            quantity: params.quantity,
            movementType: params.movementType,
            sourceId: params.sourceId,
            actorId: params.actorId,
            reason: params.reason,
            createdAt: params.timestamp,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
    ];
  }
}
