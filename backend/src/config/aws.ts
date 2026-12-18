import { DynamoDBClient, type DynamoDBClientConfig } from '@aws-sdk/client-dynamodb';
import { S3Client, type S3ClientConfig } from '@aws-sdk/client-s3';
import { getEnv } from './env';

let dynamoClientInstance: DynamoDBClient | undefined;
let s3ClientInstance: S3Client | undefined;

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

export function createS3Client(): S3Client {
  const env = getEnv();
  const config: S3ClientConfig = {
    region: env.AWS_REGION,
    maxAttempts: 3,
    // Prevent SDK v3 from injecting optional checksum headers/params into presigned PUT URLs
    // that are not listed in UploadBucket's narrow CORS AllowedHeaders.
    requestChecksumCalculation: 'WHEN_REQUIRED',
  };
  return new S3Client(config);
}

export function getS3Client(): S3Client {
  if (!s3ClientInstance) {
    s3ClientInstance = createS3Client();
  }
  return s3ClientInstance;
}

export function resetS3Client(): void {
  s3ClientInstance = undefined;
}
