"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DynamoRepository = exports.KeyBuilder = exports.DYNAMODB_INDEXES = void 0;
exports.getDynamoDocumentClient = getDynamoDocumentClient;
exports.resetDynamoDocumentClient = resetDynamoDocumentClient;
exports.getTableName = getTableName;
exports.getTransactionCancellationReasons = getTransactionCancellationReasons;
exports.isConditionalFailureReason = isConditionalFailureReason;
exports.isConditionalCheckFailure = isConditionalCheckFailure;
const client_dynamodb_1 = require("@aws-sdk/client-dynamodb");
const lib_dynamodb_1 = require("@aws-sdk/lib-dynamodb");
const aws_1 = require("./aws");
const env_1 = require("./env");
exports.DYNAMODB_INDEXES = {
    GSI1: { name: 'GSI1', pk: 'GSI1PK', sk: 'GSI1SK' },
    GSI2: { name: 'GSI2', pk: 'GSI2PK', sk: 'GSI2SK' },
    GSI3: { name: 'GSI3', pk: 'GSI3PK', sk: 'GSI3SK' },
};
exports.KeyBuilder = {
    user: (userId) => ({ PK: `USER#${userId}`, SK: 'PROFILE' }),
    centre: (centreId) => ({ PK: `CENTER#${centreId}`, SK: 'PROFILE' }),
    centreStock: (centreId, itemType) => ({
        PK: `CENTER#${centreId}`,
        SK: `STOCK#${itemType}`,
    }),
    stockMovement: (centreId, isoTimestamp, movementId) => ({
        PK: `CENTER#${centreId}`,
        SK: `MOVEMENT#${isoTimestamp}#${movementId}`,
    }),
    stockSourceGuard: (centreId, sourceType, sourceId, itemType) => ({
        PK: `CENTER#${centreId}`,
        SK: `STOCK_SOURCE#${sourceType}#${sourceId}#${itemType}`,
    }),
    donation: (donationId) => ({ PK: `DONATION#${donationId}`, SK: 'META' }),
    donationEvent: (donationId, isoTimestamp, eventId) => ({
        PK: `DONATION#${donationId}`,
        SK: `EVENT#${isoTimestamp}#${eventId}`,
    }),
    shelter: (shelterId) => ({ PK: `SHELTER#${shelterId}`, SK: 'PROFILE' }),
    shelterRequest: (shelterId, requestId) => ({
        PK: `SHELTER#${shelterId}`,
        SK: `REQUEST#${requestId}`,
    }),
    requestLookup: (requestId) => ({
        PK: `REQUEST#${requestId}`,
        SK: 'META',
    }),
    volunteer: (volunteerId) => ({ PK: `VOLUNTEER#${volunteerId}`, SK: 'PROFILE' }),
    volunteerTask: (volunteerId, taskId) => ({
        PK: `VOLUNTEER#${volunteerId}`,
        SK: `TASK#${taskId}`,
    }),
    bundle: (bundleId) => ({ PK: `BUNDLE#${bundleId}`, SK: 'META' }),
    reservation: (reservationId) => ({ PK: `RESERVATION#${reservationId}`, SK: 'META' }),
    reservationEvent: (reservationId, isoTimestamp, eventId) => ({
        PK: `RESERVATION#${reservationId}`,
        SK: `EVENT#${isoTimestamp}#${eventId}`,
    }),
    delivery: (deliveryId) => ({ PK: `DELIVERY#${deliveryId}`, SK: 'META' }),
    deliveryEvent: (deliveryId, isoTimestamp, eventId) => ({
        PK: `DELIVERY#${deliveryId}`,
        SK: `EVENT#${isoTimestamp}#${eventId}`,
    }),
    idempotency: (actorId, operation, key) => ({
        PK: `IDEMPOTENCY#${actorId}#${operation}`,
        SK: `KEY#${key}`,
    }),
};
let docClientInstance;
function getDynamoDocumentClient() {
    if (!docClientInstance) {
        docClientInstance = lib_dynamodb_1.DynamoDBDocumentClient.from((0, aws_1.getDynamoDBClient)(), {
            marshallOptions: {
                removeUndefinedValues: true,
                convertEmptyValues: false,
            },
            unmarshallOptions: {
                wrapNumbers: false,
            },
        });
    }
    return docClientInstance;
}
function resetDynamoDocumentClient() {
    docClientInstance = undefined;
}
function getTableName() {
    return (0, env_1.getEnv)().DYNAMODB_TABLE;
}
function getTransactionCancellationReasons(error) {
    if (typeof error !== 'object' || error === null) {
        return null;
    }
    const maybeError = error;
    const isCanceled = error instanceof client_dynamodb_1.TransactionCanceledException ||
        maybeError.name === 'TransactionCanceledException';
    if (!isCanceled) {
        return null;
    }
    if (!Array.isArray(maybeError.CancellationReasons)) {
        return [];
    }
    return maybeError.CancellationReasons.map((reason) => ({
        code: reason.Code,
        message: reason.Message,
    }));
}
function isConditionalFailureReason(reasons, index) {
    if (!reasons || index < 0 || index >= reasons.length) {
        return false;
    }
    return reasons[index]?.code === 'ConditionalCheckFailed';
}
function isConditionalCheckFailure(error) {
    return (error instanceof client_dynamodb_1.ConditionalCheckFailedException ||
        error instanceof client_dynamodb_1.TransactionCanceledException ||
        (typeof error === 'object' &&
            error !== null &&
            'name' in error &&
            (error.name === 'ConditionalCheckFailedException' ||
                error.name === 'TransactionCanceledException')));
}
/**
 * Reusable DynamoDB single-table data access layer.
 * Intentionally omits Scan operations to enforce key/GSI-based access patterns.
 */
class DynamoRepository {
    docClient;
    tableName;
    constructor(docClient = getDynamoDocumentClient(), tableName = getTableName()) {
        this.docClient = docClient;
        this.tableName = tableName;
    }
    getTableName() {
        return this.tableName;
    }
    async getItem(key, options) {
        const result = await this.docClient.send(new lib_dynamodb_1.GetCommand({
            TableName: this.tableName,
            Key: key,
            ...options,
        }));
        return result.Item ?? null;
    }
    async putItem(item, options) {
        await this.docClient.send(new lib_dynamodb_1.PutCommand({
            TableName: this.tableName,
            Item: item,
            ...options,
        }));
    }
    async updateItem(key, options) {
        return this.docClient.send(new lib_dynamodb_1.UpdateCommand({
            TableName: this.tableName,
            Key: key,
            ...options,
        }));
    }
    async deleteItem(key, options) {
        await this.docClient.send(new lib_dynamodb_1.DeleteCommand({
            TableName: this.tableName,
            Key: key,
            ...options,
        }));
    }
    async queryItems(input) {
        const result = await this.docClient.send(new lib_dynamodb_1.QueryCommand({
            TableName: this.tableName,
            ...input,
        }));
        return {
            items: result.Items ?? [],
            lastEvaluatedKey: result.LastEvaluatedKey,
        };
    }
    async transactWrite(transactItems, clientRequestToken) {
        await this.docClient.send(new lib_dynamodb_1.TransactWriteCommand({
            TransactItems: transactItems,
            ClientRequestToken: clientRequestToken,
        }));
    }
    async checkTableConnectivity() {
        const client = (0, aws_1.getDynamoDBClient)();
        const res = await client.send(new client_dynamodb_1.DescribeTableCommand({
            TableName: this.tableName,
        }));
        return res.Table?.TableStatus === 'ACTIVE';
    }
}
exports.DynamoRepository = DynamoRepository;
//# sourceMappingURL=dynamodb.js.map