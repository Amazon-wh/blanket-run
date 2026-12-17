import { DynamoDBClient, type DynamoDBClientConfig } from '@aws-sdk/client-dynamodb';
import { getEnv } from './env';

let dynamoClientInstance: DynamoDBClient | undefined;

export function createDynamoDBClient(): DynamoDBClient {
  const env = getEnv();
  const config: DynamoDBClientConfig = {
    region: env.AWS_REGION,
    maxAttempts: 3,
  };

  if (env.DYNAMODB_ENDPOINT) {
    config.endpoint = env.DYNAMODB_ENDPOINT;
  }

  return new DynamoDBClient(config);
}

export function getDynamoDBClient(): DynamoDBClient {
  if (!dynamoClientInstance) {
    dynamoClientInstance = createDynamoDBClient();
  }
  return dynamoClientInstance;
}

export function resetDynamoDBClient(): void {
  dynamoClientInstance = undefined;
}
