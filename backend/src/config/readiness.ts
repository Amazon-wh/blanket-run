import { randomUUID } from 'node:crypto';
import { getDynamoDBClient } from './aws';
import { getEnv } from './env';
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';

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
  const tableName = getEnv().DYNAMODB_TABLE;
  const documentClient = DynamoDBDocumentClient.from(getDynamoDBClient());
  await runDynamoDbAccessCheck((command) => {
    if (command instanceof GetCommand) return documentClient.send(command);
    if (command instanceof QueryCommand) return documentClient.send(command);
    return documentClient.send(command);
  }, tableName);
}
