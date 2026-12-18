import 'dotenv/config';
import { getEnv } from '../config/env';
import {
  CreateTableCommand,
  DescribeTableCommand,
  DescribeTimeToLiveCommand,
  DynamoDBClient,
  ResourceNotFoundException,
  UpdateTimeToLiveCommand,
  waitUntilTableExists,
} from '@aws-sdk/client-dynamodb';
import {
  assertLocalDynamoDbEndpoint,
  LOCAL_DYNAMODB_ENDPOINT,
} from './dynamodb-safety';

async function main(): Promise<void> {
  assertLocalDynamoDbEndpoint(process.env.DYNAMODB_ENDPOINT);

  const tableName = getEnv().DYNAMODB_TABLE ?? 'BlanketRun';
  const client = new DynamoDBClient({
    endpoint: LOCAL_DYNAMODB_ENDPOINT,
    region: process.env.AWS_REGION ?? 'ap-south-1',
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  });

  const indexes = ['GSI1', 'GSI2', 'GSI3'] as const;
  const attributeDefinitions = [
    { AttributeName: 'PK', AttributeType: 'S' as const },
    { AttributeName: 'SK', AttributeType: 'S' as const },
    ...indexes.flatMap((index) => [
      { AttributeName: `${index}PK`, AttributeType: 'S' as const },
      { AttributeName: `${index}SK`, AttributeType: 'S' as const },
    ]),
  ];

  let tableExists = true;
  try {
    await client.send(new DescribeTableCommand({ TableName: tableName }));
  } catch (error) {
    if (!(error instanceof ResourceNotFoundException)) throw error;
    tableExists = false;
  }

  if (!tableExists) {
    await client.send(
      new CreateTableCommand({
        TableName: tableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: attributeDefinitions,
        KeySchema: [
          { AttributeName: 'PK', KeyType: 'HASH' },
          { AttributeName: 'SK', KeyType: 'RANGE' },
        ],
        GlobalSecondaryIndexes: indexes.map((index) => ({
          IndexName: index,
          KeySchema: [
            { AttributeName: `${index}PK`, KeyType: 'HASH' },
            { AttributeName: `${index}SK`, KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        })),
      }),
    );
    await waitUntilTableExists({ client, maxWaitTime: 60 }, { TableName: tableName });
  } else {
    const { Table } = await client.send(new DescribeTableCommand({ TableName: tableName }));
    const actualKeys = (Table?.KeySchema ?? [])
      .map((key) => `${key.KeyType}:${key.AttributeName}`)
      .sort();
    const actualIndexes = (Table?.GlobalSecondaryIndexes ?? [])
      .map((index) => index.IndexName)
      .sort();
    if (
      actualKeys.join(',') !== ['HASH:PK', 'RANGE:SK'].sort().join(',') ||
      actualIndexes.join(',') !== [...indexes].sort().join(',') ||
      Table?.BillingModeSummary?.BillingMode !== 'PAY_PER_REQUEST'
    ) {
      throw new Error(
        `Existing table ${tableName} does not match the Phase 0 key, GSI, and billing schema; refusing to alter it.`,
      );
    }
  }

  const ttl = await client.send(new DescribeTimeToLiveCommand({ TableName: tableName }));
  if (ttl.TimeToLiveDescription?.TimeToLiveStatus === 'DISABLED') {
    await client.send(
      new UpdateTimeToLiveCommand({
        TableName: tableName,
        TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
      }),
    );
  }
  console.log(`Local DynamoDB table ${tableName} is ready with GSI1, GSI2, and GSI3.`);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
