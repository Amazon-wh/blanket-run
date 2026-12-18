import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  assertLocalDynamoDbEndpoint,
  LOCAL_DYNAMODB_ENDPOINT,
} from '../../src/local/dynamodb-safety';

test('allows only the configured local DynamoDB endpoint', () => {
  assert.doesNotThrow(() => assertLocalDynamoDbEndpoint(LOCAL_DYNAMODB_ENDPOINT));
});

test('rejects missing, remote, and alternate local endpoints', () => {
  for (const endpoint of [
    undefined,
    'https://dynamodb.ap-south-1.amazonaws.com',
    'http://127.0.0.1:8000',
    'http://localhost:8001',
  ]) {
    assert.throws(() => assertLocalDynamoDbEndpoint(endpoint), /require DYNAMODB_ENDPOINT/);
  }
});
