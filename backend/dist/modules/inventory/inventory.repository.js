"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InventoryRepository = void 0;
const dynamodb_1 = require("../../config/dynamodb");
class InventoryRepository {
    db;
    constructor(db = new dynamodb_1.DynamoRepository()) {
        this.db = db;
    }
    async getCentreProfile(centerId) {
        const item = await this.db.getItem(dynamodb_1.KeyBuilder.centre(centerId));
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
            status: item.status ?? 'ACTIVE',
            operatorUserIds: Array.isArray(item.operatorUserIds)
                ? item.operatorUserIds.filter((v) => typeof v === 'string')
                : typeof item.operatorUserId === 'string'
                    ? [item.operatorUserId]
                    : undefined,
            updatedAt: String(item.updatedAt ?? ''),
        };
    }
    async listCentres(limit, exclusiveStartKey) {
        const result = await this.db.queryItems({
            IndexName: dynamodb_1.DYNAMODB_INDEXES.GSI1.name,
            KeyConditionExpression: 'GSI1PK = :pk',
            ExpressionAttributeValues: {
                ':pk': 'CENTER#ACTIVE',
            },
            Limit: limit,
            ExclusiveStartKey: exclusiveStartKey,
        });
        const items = result.items.map((item) => ({
            centerId: String(item.centerId ?? ''),
            name: String(item.name ?? ''),
            location: String(item.location ?? ''),
            latitude: Number(item.latitude ?? 0),
            longitude: Number(item.longitude ?? 0),
            geohash: String(item.geohash ?? ''),
            status: item.status ?? 'ACTIVE',
            updatedAt: String(item.updatedAt ?? ''),
        }));
        return {
            items,
            lastEvaluatedKey: result.lastEvaluatedKey,
        };
    }
    async getCentreInventory(centerId) {
        const result = await this.db.queryItems({
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
            ExpressionAttributeValues: {
                ':pk': `CENTER#${centerId}`,
                ':skPrefix': 'STOCK#',
            },
        });
        return result.items.map((item) => ({
            centerId: String(item.centerId ?? centerId),
            itemType: item.itemType,
            totalReceived: Number(item.totalReceived ?? 0),
            available: Number(item.available ?? 0),
            reserved: Number(item.reserved ?? 0),
            pickedUp: Number(item.pickedUp ?? 0),
            delivered: Number(item.delivered ?? 0),
            updatedAt: String(item.updatedAt ?? ''),
        }));
    }
    async getCentreMovements(centerId, limit = 50) {
        const result = await this.db.queryItems({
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
            itemType: item.itemType,
            quantity: Number(item.quantity ?? 0),
            movementType: item.movementType,
            sourceId: String(item.sourceId ?? ''),
            actorId: String(item.actorId ?? ''),
            reason: String(item.reason ?? ''),
            createdAt: String(item.createdAt ?? ''),
        }));
    }
    buildStockAdditionTransactItems(params) {
        const tableName = this.db.getTableName();
        const stockKey = dynamodb_1.KeyBuilder.centreStock(params.centerId, params.itemType);
        const movementKey = dynamodb_1.KeyBuilder.stockMovement(params.centerId, params.timestamp, params.movementId);
        const guardKey = dynamodb_1.KeyBuilder.stockSourceGuard(params.centerId, params.sourceType, params.sourceId, params.itemType);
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
                    UpdateExpression: 'SET entityType = if_not_exists(entityType, :entityType), ' +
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
    async executeStockAdditionTransaction(params) {
        const items = this.buildStockAdditionTransactItems(params);
        await this.db.transactWrite(items);
    }
    buildStockTransitionTransactItems(params) {
        const tableName = this.db.getTableName();
        const stockKey = dynamodb_1.KeyBuilder.centreStock(params.centerId, params.itemType);
        const movementKey = dynamodb_1.KeyBuilder.stockMovement(params.centerId, params.timestamp, params.movementId);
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
exports.InventoryRepository = InventoryRepository;
//# sourceMappingURL=inventory.repository.js.map