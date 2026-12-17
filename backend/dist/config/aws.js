"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createDynamoDBClient = createDynamoDBClient;
exports.getDynamoDBClient = getDynamoDBClient;
exports.resetDynamoDBClient = resetDynamoDBClient;
const client_dynamodb_1 = require("@aws-sdk/client-dynamodb");
const env_1 = require("./env");
let dynamoClientInstance;
function createDynamoDBClient() {
    const env = (0, env_1.getEnv)();
    const config = {
        region: env.AWS_REGION,
        maxAttempts: 3,
    };
    if (env.DYNAMODB_ENDPOINT) {
        config.endpoint = env.DYNAMODB_ENDPOINT;
    }
    return new client_dynamodb_1.DynamoDBClient(config);
}
function getDynamoDBClient() {
    if (!dynamoClientInstance) {
        dynamoClientInstance = createDynamoDBClient();
    }
    return dynamoClientInstance;
}
function resetDynamoDBClient() {
    dynamoClientInstance = undefined;
}
//# sourceMappingURL=aws.js.map