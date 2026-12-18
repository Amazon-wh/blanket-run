
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { env } from './env.js';

const clientConfig = {
  region: env.AWS_REGION,
  ...(env.DYNAMODB_ENDPOINT
    ? { endpoint: env.DYNAMODB_ENDPOINT }
    : {}),
};

export const dynamoDBClient = new DynamoDBClient(clientConfig);
