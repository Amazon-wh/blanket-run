import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DynamoRepository } from '../../src/config/dynamodb';
import { InventoryRepository } from '../../src/modules/inventory/inventory.repository';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { createTestHarness, type TestHarness } from '../helpers/testApp';

describe('Inventory Module Integration Tests', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  beforeEach(() => {
    harness.db.clear();
  });

  it('lists centres via GSI1 and retrieves centre inventory accurately', async () => {
    harness.db.seedItem({
      PK: 'CENTER#C101',
      SK: 'PROFILE',
      GSI1PK: 'CENTER#ACTIVE',
      GSI1SK: 'CENTER#C101',
      entityType: 'CENTER',
      centerId: 'C101',
      name: 'Patna Central Relief Hub',
      location: 'Patna Junction',
      latitude: 25.5941,
      longitude: 85.1376,
      geohash: 'tu9s7',
      status: 'ACTIVE',
      operatorUserIds: ['op-1'],
      updatedAt: '2026-12-18T00:00:00.000Z',
    });

    const donorToken = await harness.signToken('DONOR', 'donor-1');
    const opToken = await harness.signToken('CENTRE_OPERATOR', 'op-1');

    const centresRes = await request(harness.app)
      .get('/api/v1/centres')
      .set('Authorization', `Bearer ${donorToken}`);

    expect(centresRes.status).toBe(200);
    expect(centresRes.body.data).toHaveLength(1);
    expect(centresRes.body.data[0].centerId).toBe('C101');
    // Does not leak internal operatorUserIds
    expect(centresRes.body.data[0].operatorUserIds).toBeUndefined();

    const addRes = await request(harness.app)
      .post('/api/v1/centres/C101/stock')
      .set('Authorization', `Bearer ${opToken}`)
      .send({
        itemType: 'BLANKET',
        quantity: 25,
        sourceType: 'ADJUSTMENT',
        sourceId: 'ADJ-2026-001',
        reason: 'Opening audited inventory count',
      });

    expect(addRes.status).toBe(201);
    expect(addRes.body.data.movement.movementType).toBe('ADJUSTMENT');
    expect(addRes.body.data.inventory[0]).toMatchObject({
      centerId: 'C101',
      itemType: 'BLANKET',
      totalReceived: 25,
      available: 25,
      reserved: 0,
      pickedUp: 0,
      delivered: 0,
    });
  });

  it('prevents duplicate stock addition for the same sourceId and preserves invariant', async () => {
    const opToken = await harness.signToken('CENTRE_OPERATOR', 'op-1', {
      'custom:centerId': 'C101',
    });
    const payload = {
      itemType: 'JACKET',
      quantity: 12,
      sourceType: 'DONATION',
      sourceId: 'DON-123',
      reason: 'Verified donation intake',
    };

    const first = await request(harness.app)
      .post('/api/v1/centres/C101/stock')
      .set('Authorization', `Bearer ${opToken}`)
      .send(payload);
    expect(first.status).toBe(201);

    const duplicate = await request(harness.app)
      .post('/api/v1/centres/C101/stock')
      .set('Authorization', `Bearer ${opToken}`)
      .send(payload);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('STATE_CONFLICT');

    const inv = await request(harness.app)
      .get('/api/v1/centres/C101/inventory')
      .set('Authorization', `Bearer ${opToken}`);
    const stock = inv.body.data.items[0];
    expect(stock.totalReceived).toBe(12);
    expect(stock.totalReceived).toBe(
      stock.available + stock.reserved + stock.pickedUp + stock.delivered,
    );
  });

  it('rejects unauthorized stock updates (wrong role or wrong centre operator)', async () => {
    harness.db.seedItem({
      PK: 'CENTER#C101',
      SK: 'PROFILE',
      centerId: 'C101',
      status: 'ACTIVE',
      operatorUserIds: ['op-assigned'],
    });

    const volunteerToken = await harness.signToken('VOLUNTEER', 'vol-1');
    const wrongOpToken = await harness.signToken('CENTRE_OPERATOR', 'op-other');

    const volRes = await request(harness.app)
      .post('/api/v1/centres/C101/stock')
      .set('Authorization', `Bearer ${volunteerToken}`)
      .send({
        itemType: 'BLANKET',
        quantity: 5,
        sourceType: 'ADJUSTMENT',
        sourceId: 'ADJ-1',
        reason: 'Unauthorized attempt',
      });
    expect(volRes.status).toBe(403);

    const wrongOpRes = await request(harness.app)
      .post('/api/v1/centres/C101/stock')
      .set('Authorization', `Bearer ${wrongOpToken}`)
      .send({
        itemType: 'BLANKET',
        quantity: 5,
        sourceType: 'ADJUSTMENT',
        sourceId: 'ADJ-1',
        reason: 'Cross-centre attempt',
      });
    expect(wrongOpRes.status).toBe(403);
  });

  it('rejects CENTRE_OPERATOR without explicit membership or centre claim and allows ADMIN', async () => {
    harness.db.seedItem({
      PK: 'CENTER#C202',
      SK: 'PROFILE',
      centerId: 'C202',
      status: 'ACTIVE',
    });

    const unlinkedOpToken = await harness.signToken('CENTRE_OPERATOR', 'op-unlinked');
    const adminToken = await harness.signToken('ADMIN', 'admin-1');

    const unlinkedGet = await request(harness.app)
      .get('/api/v1/centres/C202/inventory')
      .set('Authorization', `Bearer ${unlinkedOpToken}`);
    expect(unlinkedGet.status).toBe(403);

    const unlinkedPost = await request(harness.app)
      .post('/api/v1/centres/C202/stock')
      .set('Authorization', `Bearer ${unlinkedOpToken}`)
      .send({
        itemType: 'BLANKET',
        quantity: 5,
        sourceType: 'ADJUSTMENT',
        sourceId: 'ADJ-UNLINKED',
        reason: 'Should be rejected without membership',
      });
    expect(unlinkedPost.status).toBe(403);

    const adminPost = await request(harness.app)
      .post('/api/v1/centres/C202/stock')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        itemType: 'BLANKET',
        quantity: 5,
        sourceType: 'ADJUSTMENT',
        sourceId: 'ADJ-ADMIN',
        reason: 'Admin override',
      });
    expect(adminPost.status).toBe(201);
  });

  it('rolls back completely on failed transaction without leaving partial stock or movement updates', async () => {
    const repo = new InventoryRepository(harness.db as unknown as DynamoRepository);
    const service = new InventoryService(repo);
    const adminUser = {
      userId: 'admin-1',
      role: 'ADMIN' as const,
      groups: ['ADMIN'],
      tokenUse: 'id' as const,
    };

    // Seed an existing movement at the exact key to force Put failure on item #3 of the transaction
    const fixedTimestamp = '2026-12-18T12:00:00.000Z';
    const fixedMovementId = 'mov-collision';
    harness.db.seedItem({
      PK: 'CENTER#C101',
      SK: `MOVEMENT#${fixedTimestamp}#${fixedMovementId}`,
      entityType: 'STOCK_MOVEMENT',
    });

    await expect(
      repo.executeStockAdditionTransaction({
        centerId: 'C101',
        itemType: 'BLANKET',
        quantity: 50,
        movementId: fixedMovementId,
        movementType: 'ADJUSTMENT',
        sourceType: 'ADJUSTMENT',
        sourceId: 'ADJ-FAIL-TEST',
        actorId: adminUser.userId,
        reason: 'Should roll back completely',
        timestamp: fixedTimestamp,
      }),
    ).rejects.toThrow();

    // Verify neither STOCK#BLANKET nor STOCK_SOURCE guard was written
    const inv = await service.getCentreInventory(adminUser, 'C101');
    expect(inv.items).toHaveLength(0);
    expect(
      harness.db.inspectItem('CENTER#C101', 'STOCK_SOURCE#ADJUSTMENT#ADJ-FAIL-TEST#BLANKET'),
    ).toBeNull();
  });
});
