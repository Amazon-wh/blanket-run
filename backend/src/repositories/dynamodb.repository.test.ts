
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { mockClient } from 'aws-sdk-client-mock';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
  DeleteCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';

import {
  getItem,
  putItem,
  updateItem,
  deleteItem,
  queryItems,
  transactWriteItems,
} from './dynamodb.repository.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

afterEach(() => {
  ddbMock.reset();
});

describe('DynamoDB repository', () => {
  it('gets an item using PK and SK', async () => {
    const expected = { PK: 'USER#1', SK: 'PROFILE' };

    ddbMock.on(GetCommand).resolves({ Item: expected });

    const result = await getItem('USER#1', 'PROFILE');

    assert.deepEqual(result, expected);
  });

  it('puts an item into DynamoDB', async () => {
    ddbMock.on(PutCommand).resolves({});

    await putItem({
      PK: 'USER#1',
      SK: 'PROFILE',
    });

    assert.equal(ddbMock.commandCalls(PutCommand).length, 1);
  });

  it('updates an item and returns updated attributes', async () => {
    const expected = { PK: 'USER#1', SK: 'PROFILE', name: 'Test' };

    ddbMock.on(UpdateCommand).resolves({
      Attributes: expected,
    });

    const result = await updateItem({
      Key: { PK: 'USER#1', SK: 'PROFILE' },
      UpdateExpression: 'SET #name = :name',
      ExpressionAttributeNames: { '#name': 'name' },
      ExpressionAttributeValues: { ':name': 'Test' },
    });

    assert.deepEqual(result, expected);
  });

  it('deletes an item using PK and SK', async () => {
    ddbMock.on(DeleteCommand).resolves({});

    await deleteItem('USER#1', 'PROFILE');

    assert.equal(ddbMock.commandCalls(DeleteCommand).length, 1);
  });

  it('queries items and returns pagination information', async () => {
    const items = [
      { PK: 'CENTER#1', SK: 'STOCK#BLANKET' },
    ];

    const lastEvaluatedKey = {
      PK: 'CENTER#1',
      SK: 'STOCK#BLANKET',
    };

    ddbMock.on(QueryCommand).resolves({
      Items: items,
      LastEvaluatedKey: lastEvaluatedKey,
    });

    const result = await queryItems({
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: {
        ':pk': 'CENTER#1',
      },
      IndexName: 'GSI1',
    });

    assert.deepEqual(result.items, items);
    assert.deepEqual(result.lastEvaluatedKey, lastEvaluatedKey);
  });

  it('supports DynamoDB transactions', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    await transactWriteItems({
      TransactItems: [
        {
          Put: {
            TableName: 'BlanketRun',
            Item: {
              PK: 'USER#1',
              SK: 'PROFILE',
            },
          },
        },
      ],
    });

    assert.equal(
      ddbMock.commandCalls(TransactWriteCommand).length,
      1,
    );
  });
});

