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
    const hostname = new URL(env.DYNAMODB_ENDPOINT).hostname;
    if (["localhost", "127.0.0.1", "[::1]"].includes(hostname)) {
      config.credentials = { accessKeyId: "local", secretAccessKey: "local" };
    }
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
