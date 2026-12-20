"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SheltersRepository = void 0;
const dynamodb_1 = require("../../config/dynamodb");
function mapShelter(item) {
    return {
        shelterId: String(item.shelterId ?? ''),
        operatorUserId: String(item.operatorUserId ?? ''),
        name: String(item.name ?? ''),
        location: String(item.location ?? ''),
        latitude: Number(item.latitude ?? 0),
        longitude: Number(item.longitude ?? 0),
        geohash: String(item.geohash ?? ''),
        ...(item.contact ? { contact: item.contact } : {}),
        status: item.status ?? 'ACTIVE',
        createdAt: String(item.createdAt ?? ''),
        updatedAt: String(item.updatedAt ?? ''),
    };
}
function mapShelterRequest(item) {
    return {
        requestId: String(item.requestId ?? ''),
        shelterId: String(item.shelterId ?? ''),
        createdBy: String(item.createdBy ?? ''),
        items: item.items ?? [],
        itemTypes: item.itemTypes ?? [],
        urgency: item.urgency,
        status: item.status,
        ...(typeof item.notes === 'string' ? { notes: item.notes } : {}),
        createdAt: String(item.createdAt ?? ''),
        updatedAt: String(item.updatedAt ?? ''),
        ...(typeof item.cancelledAt === 'string' ? { cancelledAt: item.cancelledAt } : {}),
        ...(typeof item.cancelledBy === 'string' ? { cancelledBy: item.cancelledBy } : {}),
        ...(typeof item.cancellationReason === 'string'
            ? { cancellationReason: item.cancellationReason }
            : {}),
    };
}
class SheltersRepository {
    db;
    constructor(db = new dynamodb_1.DynamoRepository()) {
        this.db = db;
    }
    async createShelter(shelter) {
        const key = dynamodb_1.KeyBuilder.shelter(shelter.shelterId);
        await this.db.putItem({
            ...key,
            entityType: 'SHELTER',
            GSI2PK: `GEO#${shelter.geohash}`,
            GSI2SK: `SHELTER#${shelter.shelterId}`,
            ...shelter,
        }, {
            ConditionExpression: 'attribute_not_exists(PK)',
        });
    }
    async getShelterById(shelterId) {
        const item = await this.db.getItem(dynamodb_1.KeyBuilder.shelter(shelterId));
        return item ? mapShelter(item) : null;
    }
    async createRequest(request) {
        const tableName = this.db.getTableName();
        const requestKey = dynamodb_1.KeyBuilder.shelterRequest(request.shelterId, request.requestId);
        const lookupKey = dynamodb_1.KeyBuilder.requestLookup(request.requestId);
        await this.db.transactWrite([
            {
                Put: {
                    TableName: tableName,
                    Item: {
                        ...requestKey,
                        entityType: 'SHELTER_REQUEST',
                        GSI1PK: 'REQUEST#OPEN',
                        GSI1SK: `${request.urgency}#${request.createdAt}#${request.requestId}`,
                        ...request,
                    },
                    ConditionExpression: 'attribute_not_exists(PK)',
                },
            },
            {
                Put: {
                    TableName: tableName,
                    Item: {
                        ...lookupKey,
                        entityType: 'REQUEST_LOOKUP',
                        requestId: request.requestId,
                        shelterId: request.shelterId,
                        createdAt: request.createdAt,
                    },
                    ConditionExpression: 'attribute_not_exists(PK)',
                },
            },
        ]);
    }
    async getRequestById(requestId) {
        const lookup = await this.db.getItem(dynamodb_1.KeyBuilder.requestLookup(requestId));
        if (!lookup || typeof lookup.shelterId !== 'string') {
            return null;
        }
        const item = await this.db.getItem(dynamodb_1.KeyBuilder.shelterRequest(lookup.shelterId, requestId));
        return item ? mapShelterRequest(item) : null;
    }
    async queryOpenRequestsByUrgency(params) {
        const exprValues = {
            ':pk': 'REQUEST#OPEN',
            ':skPrefix': `${params.urgency}#`,
        };
        let filterExpression;
        if (params.itemType) {
            filterExpression = 'contains(itemTypes, :itemType)';
            exprValues[':itemType'] = params.itemType;
        }
        const result = await this.db.queryItems({
            IndexName: dynamodb_1.DYNAMODB_INDEXES.GSI1.name,
            KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
            ...(filterExpression ? { FilterExpression: filterExpression } : {}),
            ExpressionAttributeValues: exprValues,
            ScanIndexForward: true,
            Limit: params.limit,
            ExclusiveStartKey: params.exclusiveStartKey,
        });
        return {
            items: result.items.map(mapShelterRequest),
            lastEvaluatedKey: result.lastEvaluatedKey,
        };
    }
    async updateRequest(params) {
        const key = dynamodb_1.KeyBuilder.shelterRequest(params.shelterId, params.requestId);
        const setParts = [
            'items = :items',
            'itemTypes = :itemTypes',
            'urgency = :urgency',
            'updatedAt = :updatedAt',
        ];
        const exprValues = {
            ':items': params.items,
            ':itemTypes': params.itemTypes,
            ':urgency': params.urgency,
            ':updatedAt': params.updatedAt,
            ':expectedStatus': params.expectedStatus,
            ':expectedUpdatedAt': params.expectedUpdatedAt,
        };
        if (params.notes !== undefined) {
            setParts.push('notes = :notes');
            exprValues[':notes'] = params.notes;
        }
        if (params.keepInOpenIndex) {
            setParts.push('GSI1PK = :gsi1pk', 'GSI1SK = :gsi1sk');
            exprValues[':gsi1pk'] = 'REQUEST#OPEN';
            exprValues[':gsi1sk'] = `${params.urgency}#${params.createdAt}#${params.requestId}`;
        }
        await this.db.updateItem(key, {
            UpdateExpression: `SET ${setParts.join(', ')}`,
            ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus AND updatedAt = :expectedUpdatedAt',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: exprValues,
        });
    }
    async cancelRequest(params) {
        const key = dynamodb_1.KeyBuilder.shelterRequest(params.shelterId, params.requestId);
        const setParts = [
            '#status = :cancelled',
            'cancelledBy = :cancelledBy',
            'cancelledAt = :cancelledAt',
            'updatedAt = :cancelledAt',
        ];
        const exprValues = {
            ':cancelled': 'CANCELLED',
            ':cancelledBy': params.cancelledBy,
            ':cancelledAt': params.cancelledAt,
            ':expectedStatus': params.expectedStatus,
        };
        if (params.reason !== undefined) {
            setParts.push('cancellationReason = :reason');
            exprValues[':reason'] = params.reason;
        }
        await this.db.updateItem(key, {
            UpdateExpression: `SET ${setParts.join(', ')} REMOVE GSI1PK, GSI1SK`,
            ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: exprValues,
        });
    }
    buildRequestStateUpdateTransactItem(params) {
        const tableName = this.db.getTableName();
        const key = dynamodb_1.KeyBuilder.shelterRequest(params.shelterId, params.requestId);
        const setParts = ['#status = :nextStatus', 'items = :items', 'updatedAt = :updatedAt'];
        const exprValues = {
            ':nextStatus': params.nextStatus,
            ':items': params.items,
            ':updatedAt': params.updatedAt,
            ':expectedStatus': params.expectedStatus,
            ':expectedUpdatedAt': params.expectedUpdatedAt,
        };
        let updateExpression;
        if (params.keepInOpenIndex) {
            setParts.push('GSI1PK = :gsi1pk', 'GSI1SK = :gsi1sk');
            exprValues[':gsi1pk'] = 'REQUEST#OPEN';
            exprValues[':gsi1sk'] = `${params.urgency}#${params.createdAt}#${params.requestId}`;
            updateExpression = `SET ${setParts.join(', ')}`;
        }
        else {
            updateExpression = `SET ${setParts.join(', ')} REMOVE GSI1PK, GSI1SK`;
        }
        return {
            Update: {
                TableName: tableName,
                Key: key,
                UpdateExpression: updateExpression,
                ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus AND updatedAt = :expectedUpdatedAt',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: exprValues,
            },
        };
    }
}
exports.SheltersRepository = SheltersRepository;
//# sourceMappingURL=shelters.repository.js.map