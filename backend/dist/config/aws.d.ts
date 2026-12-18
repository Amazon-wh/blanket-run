import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
export declare function createDynamoDBClient(): DynamoDBClient;
export declare function getDynamoDBClient(): DynamoDBClient;
export declare function resetDynamoDBClient(): void;
