"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DonationsRepository = void 0;
const dynamodb_1 = require("../../config/dynamodb");
function mapDonationRecord(item) {
    return {
        donationId: String(item.donationId ?? ''),
        donorId: String(item.donorId ?? ''),
        items: item.items ?? [],
        fulfilmentMethod: item.fulfilmentMethod,
        ...(item.pickupLocation ? { pickupLocation: item.pickupLocation } : {}),
        ...(item.photos ? { photos: item.photos } : {}),
        ...(typeof item.notes === 'string' ? { notes: item.notes } : {}),
        status: item.status,
        ...(typeof item.centerId === 'string' ? { centerId: item.centerId } : {}),
        ...(typeof item.verifiedBy === 'string' ? { verifiedBy: item.verifiedBy } : {}),
        ...(typeof item.verifiedAt === 'string' ? { verifiedAt: item.verifiedAt } : {}),
        ...(item.acceptedItems ? { acceptedItems: item.acceptedItems } : {}),
        ...(item.rejectedItems
            ? { rejectedItems: item.rejectedItems }
            : {}),
        ...(typeof item.verificationNotes === 'string'
            ? { verificationNotes: item.verificationNotes }
            : {}),
        createdAt: String(item.createdAt ?? ''),
        updatedAt: String(item.updatedAt ?? ''),
    };
}
class DonationsRepository {
    db;
    constructor(db = new dynamodb_1.DynamoRepository()) {
        this.db = db;
    }
    async createDonation(record, eventId, actorId) {
        const tableName = this.db.getTableName();
        const donationKey = dynamodb_1.KeyBuilder.donation(record.donationId);
        const eventKey = dynamodb_1.KeyBuilder.donationEvent(record.donationId, record.createdAt, eventId);
        await this.db.transactWrite([
            {
                Put: {
                    TableName: tableName,
                    Item: {
                        ...donationKey,
                        entityType: 'DONATION',
                        GSI1PK: `DONOR#${record.donorId}`,
                        GSI1SK: `DONATION#${record.createdAt}#${record.donationId}`,
                        ...record,
                    },
                    ConditionExpression: 'attribute_not_exists(PK)',
                },
            },
            {
                Put: {
                    TableName: tableName,
                    Item: {
                        ...eventKey,
                        entityType: 'DONATION_EVENT',
                        eventId,
                        donationId: record.donationId,
                        fromStatus: null,
                        toStatus: record.status,
                        actorId,
                        createdAt: record.createdAt,
                    },
                    ConditionExpression: 'attribute_not_exists(PK)',
                },
            },
        ]);
    }
    async getDonationById(donationId) {
        const item = await this.db.getItem(dynamodb_1.KeyBuilder.donation(donationId));
        if (!item) {
            return null;
        }
        return mapDonationRecord(item);
    }
    async listDonationsByDonor(donorId, limit, exclusiveStartKey) {
        const result = await this.db.queryItems({
            IndexName: dynamodb_1.DYNAMODB_INDEXES.GSI1.name,
            KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
            ExpressionAttributeValues: {
                ':pk': `DONOR#${donorId}`,
                ':skPrefix': 'DONATION#',
            },
            ScanIndexForward: false,
            Limit: limit,
            ExclusiveStartKey: exclusiveStartKey,
        });
        return {
            items: result.items.map(mapDonationRecord),
            lastEvaluatedKey: result.lastEvaluatedKey,
        };
    }
    async transitionStatus(params) {
        const tableName = this.db.getTableName();
        const donationKey = dynamodb_1.KeyBuilder.donation(params.donationId);
        const eventKey = dynamodb_1.KeyBuilder.donationEvent(params.donationId, params.timestamp, params.eventId);
        const setParts = ['#status = :nextStatus', 'updatedAt = :now'];
        const exprValues = {
            ':expectedStatus': params.expectedStatus,
            ':nextStatus': params.nextStatus,
            ':now': params.timestamp,
        };
        if (params.centerId) {
            setParts.push('centerId = :centerId');
            exprValues[':centerId'] = params.centerId;
        }
        await this.db.transactWrite([
            {
                Update: {
                    TableName: tableName,
                    Key: donationKey,
                    UpdateExpression: `SET ${setParts.join(', ')}`,
                    ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
                    ExpressionAttributeNames: { '#status': 'status' },
                    ExpressionAttributeValues: exprValues,
                },
            },
            {
                Put: {
                    TableName: tableName,
                    Item: {
                        ...eventKey,
                        entityType: 'DONATION_EVENT',
                        eventId: params.eventId,
                        donationId: params.donationId,
                        fromStatus: params.expectedStatus,
                        toStatus: params.nextStatus,
                        actorId: params.actorId,
                        ...(params.reason ? { reason: params.reason } : {}),
                        createdAt: params.timestamp,
                    },
                    ConditionExpression: 'attribute_not_exists(PK)',
                },
            },
        ]);
    }
    async executeVerificationTransaction(params) {
        const tableName = this.db.getTableName();
        const donationKey = dynamodb_1.KeyBuilder.donation(params.donationId);
        const eventKey = dynamodb_1.KeyBuilder.donationEvent(params.donationId, params.timestamp, params.eventId);
        const setParts = [
            '#status = :nextStatus',
            'centerId = :centerId',
            'verifiedBy = :verifiedBy',
            'verifiedAt = :now',
            'acceptedItems = :acceptedItems',
            'rejectedItems = :rejectedItems',
            'updatedAt = :now',
        ];
        const exprValues = {
            ':expectedStatus': params.expectedStatus,
            ':nextStatus': params.nextStatus,
            ':centerId': params.centerId,
            ':verifiedBy': params.verifiedBy,
            ':acceptedItems': params.acceptedItems,
            ':rejectedItems': params.rejectedItems,
            ':now': params.timestamp,
        };
        if (params.verificationNotes !== undefined) {
            setParts.push('verificationNotes = :verificationNotes');
            exprValues[':verificationNotes'] = params.verificationNotes;
        }
        await this.db.transactWrite([
            {
                Update: {
                    TableName: tableName,
                    Key: donationKey,
                    UpdateExpression: `SET ${setParts.join(', ')}`,
                    ConditionExpression: 'attribute_exists(PK) AND #status = :expectedStatus',
                    ExpressionAttributeNames: { '#status': 'status' },
                    ExpressionAttributeValues: exprValues,
                },
            },
            {
                Put: {
                    TableName: tableName,
                    Item: {
                        ...eventKey,
                        entityType: 'DONATION_EVENT',
                        eventId: params.eventId,
                        donationId: params.donationId,
                        fromStatus: params.expectedStatus,
                        toStatus: params.nextStatus,
                        centerId: params.centerId,
                        actorId: params.verifiedBy,
                        createdAt: params.timestamp,
                    },
                    ConditionExpression: 'attribute_not_exists(PK)',
                },
            },
            ...params.extraTransactItems,
        ]);
    }
}
exports.DonationsRepository = DonationsRepository;
//# sourceMappingURL=donations.repository.js.map