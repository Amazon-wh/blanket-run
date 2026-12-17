import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { runDynamoDbAccessCheck } from './dynamodb.ts';

test('readiness verifies the base table and each configured GSI without scanning', async () => {
  const commands: Array<GetCommand | QueryCommand | TransactWriteCommand> = [];
  await runDynamoDbAccessCheck(
    async (command) => {
      commands.push(command);
      return {};
    },
    'BlanketRun',
  );

  assert.equal(commands.length, 6);
  assert.ok(commands[0] instanceof GetCommand);
  const queries = commands.slice(1, 4);
  assert.ok(queries.every((command): command is QueryCommand => command instanceof QueryCommand));
  assert.deepEqual(
    queries.map((command) => command.input.IndexName).sort(),
    ['GSI1', 'GSI2', 'GSI3'],
  );
  assert.ok(queries.every((command) => command.input.Limit === 1));
  assert.ok(commands[4] instanceof TransactWriteCommand);
  assert.ok(commands[5] instanceof TransactWriteCommand);
});
