import { describe, expect, it } from 'vitest';
import type { DynamoRepository } from '../../src/config/dynamodb';
import {
  assertSeedSafety,
  buildSeedItems,
  seedDatabase,
} from '../../src/local/seed-data';
import { InMemoryDynamoRepository } from '../helpers/inMemoryDynamo';

describe('Seed Script v1 Unit & Idempotency Tests', () => {
  it('blocks remote, missing NODE_ENV, production environment, and production-named tables by default', () => {
    expect(() =>
      assertSeedSafety({ nodeEnv: 'development', dynamoDbEndpoint: undefined, tableName: 'BlanketRun' }),
    ).toThrow(/Refusing to seed remote AWS DynamoDB/);

    expect(() =>
      assertSeedSafety({
        nodeEnv: 'development',
        dynamoDbEndpoint: 'https://dynamodb.ap-south-1.amazonaws.com',
        tableName: 'BlanketRun',
      }),
    ).toThrow(/http:\/\/localhost:8000/);

    expect(() =>
      assertSeedSafety({
        nodeEnv: undefined,
        dynamoDbEndpoint: undefined,
        tableName: 'BlanketRun',
        argv: ['--allow-remote'],
        allowRemoteSeed: 'I_UNDERSTAND_THIS_WRITES_TO_AWS',
      }),
    ).toThrow(/NODE_ENV=development/);

    expect(() =>
      assertSeedSafety({
        nodeEnv: 'staging',
        dynamoDbEndpoint: undefined,
        tableName: 'BlanketRun',
        argv: ['--allow-remote'],
        allowRemoteSeed: 'I_UNDERSTAND_THIS_WRITES_TO_AWS',
      }),
    ).toThrow(/NODE_ENV=development/);

    expect(() =>
      assertSeedSafety({
        nodeEnv: 'production',
        dynamoDbEndpoint: 'http://localhost:8000',
        tableName: 'BlanketRun',
        argv: ['--allow-remote'],
        allowRemoteSeed: 'I_UNDERSTAND_THIS_WRITES_TO_AWS',
      }),
    ).toThrow(/NODE_ENV=production/);

    for (const prodTable of ['BlanketRunProd', 'prod-blanket-run', 'blanket-run-production']) {
      expect(() =>
        assertSeedSafety({
          nodeEnv: 'development',
          dynamoDbEndpoint: 'http://localhost:8000',
          tableName: prodTable,
        }),
      ).toThrow(/production-named table/);
    }

    expect(
      assertSeedSafety({
        nodeEnv: 'development',
        dynamoDbEndpoint: 'http://localhost:8000',
        tableName: 'BlanketRun',
      }),
    ).toEqual({ mode: 'local' });

    expect(
      assertSeedSafety({
        nodeEnv: 'development',
        dynamoDbEndpoint: undefined,
        tableName: 'BlanketRun',
        argv: ['--allow-remote'],
        allowRemoteSeed: 'I_UNDERSTAND_THIS_WRITES_TO_AWS',
      }),
    ).toEqual({ mode: 'remote' });
  });

  it('builds valid centres, inventory invariants, shelters, and volunteers without extra requests or bundles', () => {
    const items = buildSeedItems();

    const centres = items.filter((i) => i.entityType === 'CENTER');
    const stocks = items.filter((i) => i.entityType === 'CENTER_STOCK');
    const shelters = items.filter((i) => i.entityType === 'SHELTER');
    const volunteers = items.filter((i) => i.entityType === 'VOLUNTEER');

    expect(centres).toHaveLength(4);
    expect(stocks).toHaveLength(8);
    expect(shelters).toHaveLength(4);
    expect(volunteers).toHaveLength(5);

    expect(items.some((i) => i.entityType === 'SHELTER_REQUEST')).toBe(false);
    expect(items.some((i) => i.entityType === 'BUNDLE')).toBe(false);

    for (const centre of centres) {
      expect(centre.GSI1PK).toBe('CENTER#ACTIVE');
      expect(String(centre.GSI2PK)).toMatch(/^GEO#[0-9a-z]{5}$/);
      expect(centre.GSI2SK).toBe(`CENTER#${centre.centerId}`);
      expect(Array.isArray(centre.operatorUserIds)).toBe(true);
      expect((centre.operatorUserIds as string[]).length).toBeGreaterThan(0);
    }

    for (const stock of stocks) {
      const total =
        Number(stock.available) +
        Number(stock.reserved) +
        Number(stock.pickedUp) +
        Number(stock.delivered);
      expect(stock.totalReceived).toBe(total);
    }

    const availableVolunteers = volunteers.filter((v) => v.availability === 'AVAILABLE');
    const offlineVolunteers = volunteers.filter((v) => v.availability === 'OFFLINE');
    expect(availableVolunteers).toHaveLength(4);
    expect(offlineVolunteers).toHaveLength(1);
    for (const vol of availableVolunteers) {
      expect(vol.GSI3PK).toBe('VOLUNTEER#AVAILABLE');
      expect(vol.GSI3SK).toBe(`${vol.geohash}#${vol.volunteerId}`);
    }
    for (const vol of offlineVolunteers) {
      expect(vol.GSI3PK).toBeUndefined();
      expect(vol.GSI3SK).toBeUndefined();
    }
  });

  it('is idempotent on repeated execution and preserves existing modified records', async () => {
    const db = new InMemoryDynamoRepository();
    const repo = db as unknown as Pick<DynamoRepository, 'putItem'>;

    const first = await seedDatabase(repo);
    expect(first.total).toBe(21);
    expect(first.created).toBe(21);
    expect(first.skipped).toBe(0);

    // Simulate live inventory modification after initial seed
    await db.updateItem(
      { PK: 'CENTER#C101', SK: 'STOCK#BLANKET' },
      {
        UpdateExpression: 'SET available = :avail, reserved = :res',
        ExpressionAttributeValues: { ':avail': 50, ':res': 30 },
      },
    );

    const second = await seedDatabase(repo);
    expect(second.total).toBe(21);
    expect(second.created).toBe(0);
    expect(second.skipped).toBe(21);
    expect(db.inspectAll()).toHaveLength(21);

    const modifiedStock = db.inspectItem('CENTER#C101', 'STOCK#BLANKET');
    expect(modifiedStock?.available).toBe(50);
    expect(modifiedStock?.reserved).toBe(30);
  });
});
