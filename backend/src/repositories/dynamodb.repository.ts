
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type QueryCommandInput,
  type UpdateCommandInput,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';

import { env } from '../config/env.js';
import { dynamoDBDocumentClient } from '../config/dynamodb.js';

import type {
  BaseDynamoDBItem,
  QueryResult,
} from '../types/dynamodb.types.js';

const TABLE_NAME = env.DYNAMODB_TABLE_NAME;

export async function getItem<T>(
  PK: string,
  SK: string,
): Promise<T | undefined> {
  const result = await dynamoDBDocumentClient.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK, SK },
    }),
  );

  return result.Item as T | undefined;
}

export async function putItem<T extends BaseDynamoDBItem>(
  item: T,
): Promise<void> {
  await dynamoDBDocumentClient.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: item,
    }),
  );
}

export async function updateItem<T>(
  input: Omit<UpdateCommandInput, 'TableName'>,
): Promise<T | undefined> {
  const result = await dynamoDBDocumentClient.send(
    new UpdateCommand({
      ...input,
      TableName: TABLE_NAME,
      ReturnValues: 'ALL_NEW',
    }),
  );

  return result.Attributes as T | undefined;
}

export async function deleteItem(
  PK: string,
  SK: string,
): Promise<void> {
  await dynamoDBDocumentClient.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: { PK, SK },
    }),
  );
}

export async function queryItems<T>(
  input: Omit<QueryCommandInput, 'TableName'>,
): Promise<QueryResult<T>> {
  const result = await dynamoDBDocumentClient.send(
    new QueryCommand({
      ...input,
      TableName: TABLE_NAME,
    }),
  );

  return {
    items: (result.Items ?? []) as T[],
    lastEvaluatedKey: result.LastEvaluatedKey,
  };
}

export async function transactWriteItems(
  input: Omit<TransactWriteCommandInput, 'TransactItems'> & {
    TransactItems: NonNullable<
      TransactWriteCommandInput['TransactItems']
    >;
  },
): Promise<void> {
  await dynamoDBDocumentClient.send(
    new TransactWriteCommand(input),
  );
}
