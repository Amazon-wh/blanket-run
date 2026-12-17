import { randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';

function createDocumentClient() {
  const endpoint = process.env.DYNAMODB_ENDPOINT;
  if (endpoint) {
    const hostname = new URL(endpoint).hostname;
    if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
      throw new Error('DYNAMODB_ENDPOINT must point to a loopback address.');
    }
  }
  const options = {
    region: process.env.AWS_REGION || 'ap-south-1',
    ...(endpoint
      ? {
          endpoint,
          credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
        }
      : {}),
  };
  return DynamoDBDocumentClient.from(new DynamoDBClient(options), {
    marshallOptions: { removeUndefinedValues: true },
  });
}

const documentClient = createDocumentClient();
const probePartition = '__phase0_access_check__';

export type DynamoDbCommand = GetCommand | QueryCommand | TransactWriteCommand;
export type DynamoDbSend = (command: DynamoDbCommand) => Promise<unknown>;

export async function runDynamoDbAccessCheck(
  send: DynamoDbSend,
  tableName: string,
): Promise<void> {
  await send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: probePartition, SK: probePartition },
    }),
  );

  await Promise.all(
    ['GSI1', 'GSI2', 'GSI3'].map((indexName) =>
      send(
        new QueryCommand({
          TableName: tableName,
          IndexName: indexName,
          KeyConditionExpression: '#partition = :probe',
          ExpressionAttributeNames: { '#partition': `${indexName}PK` },
          ExpressionAttributeValues: { ':probe': probePartition },
          Limit: 1,
        }),
      ),
    ),
  );

  const key = {
    PK: '__PHASE0_ACCESS_CHECK__',
    SK: `WRITE#${randomUUID()}`,
  };
  await send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: tableName,
            Item: { ...key, ttl: Math.floor(Date.now() / 1000) + 300 },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
      ],
    }),
  );
  await send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Delete: {
            TableName: tableName,
            Key: key,
            ConditionExpression: 'attribute_exists(PK)',
          },
        },
      ],
    }),
  );
}

export async function verifyDynamoDbAccess(): Promise<void> {
  const tableName = process.env.TABLE_NAME;
  if (!tableName) throw new Error('TABLE_NAME is required for the DynamoDB readiness check.');
  await runDynamoDbAccessCheck((command) => {
    if (command instanceof GetCommand) return documentClient.send(command);
    if (command instanceof QueryCommand) return documentClient.send(command);
    return documentClient.send(command);
  }, tableName);
}
