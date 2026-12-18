import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DynamoRepository } from '../../src/config/dynamodb';
import { BundlesRepository } from '../../src/modules/bundles/bundles.repository';
import { generateOpaqueQrTokenId } from '../../src/modules/bundles/bundles.service';
import { encodeCursor } from '../../src/utils/pagination';
import { createTestHarness, type TestHarness } from '../helpers/testApp';

describe('Bundles & QR Integration Tests', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  beforeEach(() => {
    harness.db.clear();
  });

  function seedCentreWithStock(
    centerId = 'C101',
    options?: {
      status?: 'ACTIVE' | 'INACTIVE';
      operatorUserIds?: string[];
      blankets?: number;
      jackets?: number;
    },
  ) {
    harness.db.seedItem({
      PK: `CENTER#${centerId}`,
      SK: 'PROFILE',
      GSI1PK: 'CENTER#ACTIVE',
      GSI1SK: `CENTER#${centerId}`,
      GSI2PK: 'GEO#tu9s7',
      GSI2SK: `CENTER#${centerId}`,
      entityType: 'CENTER',
      centerId,
      name: `Relief Hub ${centerId}`,
      location: 'Patna Junction',
      latitude: 25.6039,
      longitude: 85.1372,
      geohash: 'tu9s7',
      status: options?.status ?? 'ACTIVE',
      ...(options?.operatorUserIds ? { operatorUserIds: options.operatorUserIds } : {}),
      updatedAt: '2026-12-18T00:00:00.000Z',
    });

    if (options?.blankets !== undefined) {
      harness.db.seedItem({
        PK: `CENTER#${centerId}`,
        SK: 'STOCK#BLANKET',
        entityType: 'CENTER_STOCK',
        centerId,
        itemType: 'BLANKET',
        totalReceived: options.blankets,
        available: options.blankets,
        reserved: 0,
        pickedUp: 0,
        delivered: 0,
        updatedAt: '2026-12-18T00:00:00.000Z',
      });
    }

    if (options?.jackets !== undefined) {
      harness.db.seedItem({
        PK: `CENTER#${centerId}`,
        SK: 'STOCK#JACKET',
        entityType: 'CENTER_STOCK',
        centerId,
        itemType: 'JACKET',
        totalReceived: options.jackets,
        available: options.jackets,
        reserved: 0,
        pickedUp: 0,
        delivered: 0,
        updatedAt: '2026-12-18T00:00:00.000Z',
      });
    }
  }

  it('generates opaque, unique QR tokens without PII', () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      const token = generateOpaqueQrTokenId();
      expect(token).toMatch(/^brq_[A-Za-z0-9_-]{32}$/);
      tokens.add(token);
    }
    expect(tokens.size).toBe(100);
  });

  it('allows authorized CENTRE_OPERATOR to create a bundle, stores QR lookup item, and lists via GSI1', async () => {
    seedCentreWithStock('C101', { operatorUserIds: ['op-1'], blankets: 40 });
    seedCentreWithStock('C102', { operatorUserIds: ['op-2'], blankets: 20 });

    const op1Token = await harness.signToken('CENTRE_OPERATOR', 'op-1');
    const adminToken = await harness.signToken('ADMIN', 'admin-1');

    const createRes = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${op1Token}`)
      .send({
        centerId: 'C101',
        itemType: 'BLANKET',
        quantity: 15,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);
    const created = createRes.body.data;
    expect(created.bundleId).toBeTruthy();
    expect(created.centerId).toBe('C101');
    expect(created.itemType).toBe('BLANKET');
    expect(created.quantity).toBe(15);
    expect(created.status).toBe('AVAILABLE');
    expect(created.qrTokenId).toMatch(/^brq_[A-Za-z0-9_-]{32}$/);
    expect(created.qrTokenId).not.toContain('C101');
    expect(created.qrTokenId).not.toContain('op-1');

    // Verify both BUNDLE# and immutable QRTOKEN# pointer items exist in DynamoDB
    const storedBundle = harness.db.inspectItem(`BUNDLE#${created.bundleId}`, 'META');
    expect(storedBundle).not.toBeNull();
    expect(storedBundle?.GSI1PK).toBe('CENTER#C101#BUNDLES');

    const storedQrLookup = harness.db.inspectItem(`QRTOKEN#${created.qrTokenId}`, 'META');
    expect(storedQrLookup).toMatchObject({
      qrTokenId: created.qrTokenId,
      bundleId: created.bundleId,
      centerId: 'C101',
    });
    expect(storedQrLookup?.status).toBeUndefined();
    expect(storedQrLookup?.itemType).toBeUndefined();
    expect(storedQrLookup?.quantity).toBeUndefined();
    expect(storedQrLookup?.updatedAt).toBeUndefined();

    // Verify QR lookup resolves authoritative mutable state from BUNDLE#<id>/META
    await harness.db.updateItem(
      { PK: `BUNDLE#${created.bundleId}`, SK: 'META' },
      {
        UpdateExpression: 'SET #status = :nextStatus',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':nextStatus': 'PICKED_UP' },
      },
    );
    const bundlesRepo = new BundlesRepository(harness.db as unknown as DynamoRepository);
    const resolvedByQr = await bundlesRepo.getBundleByQrToken(created.qrTokenId);
    expect(resolvedByQr?.status).toBe('PICKED_UP');
    expect(resolvedByQr?.quantity).toBe(15);

    // Verify stock invariant remains untouched and bundledQuantity incremented atomically
    const stock = harness.db.inspectItem('CENTER#C101', 'STOCK#BLANKET');
    expect(stock?.available).toBe(40);
    expect(stock?.bundledQuantity).toBe(15);
    expect(stock?.totalReceived).toBe(40);

    // Create a bundle in C102 via ADMIN to verify per-centre isolation
    const c102Res = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ centerId: 'C102', itemType: 'BLANKET', quantity: 10 });
    expect(c102Res.status).toBe(201);

    // Spy on queryItems to confirm GSI1 index query (no scan)
    const querySpy = vi.spyOn(harness.db, 'queryItems');
    try {
      const listRes = await request(harness.app)
        .get('/api/v1/centres/C101/bundles')
        .set('Authorization', `Bearer ${op1Token}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.success).toBe(true);
      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0].bundleId).toBe(created.bundleId);
      expect(querySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          IndexName: 'GSI1',
          KeyConditionExpression: expect.stringContaining('GSI1PK'),
          ExpressionAttributeValues: expect.objectContaining({
            ':pk': 'CENTER#C101#BUNDLES',
          }),
        }),
      );
    } finally {
      querySpy.mockRestore();
    }
  });

  it('supports pagination when listing centre bundles', async () => {
    seedCentreWithStock('C101', { blankets: 100 });
    const adminToken = await harness.signToken('ADMIN', 'admin-1');

    for (let i = 0; i < 3; i += 1) {
      const res = await request(harness.app)
        .post('/api/v1/bundles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 10 });
      expect(res.status).toBe(201);
    }

    const page1 = await request(harness.app)
      .get('/api/v1/centres/C101/bundles?limit=2')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.nextCursor).toBeTruthy();

    const page2 = await request(harness.app)
      .get(`/api/v1/centres/C101/bundles?limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(page2.status).toBe(200);
    expect(page2.body.data).toHaveLength(1);
    expect(page2.body.nextCursor).toBeUndefined();
  });

  it('validates referenced donationId lifecycle state (ADDED_TO_INVENTORY only), centre match, and accepted quantity', async () => {
    seedCentreWithStock('C101', { blankets: 20 });
    harness.db.seedItem({
      PK: 'DONATION#D-CREATED',
      SK: 'META',
      donationId: 'D-CREATED',
      donorId: 'donor-1',
      centerId: 'C101',
      items: [{ itemType: 'BLANKET', quantity: 10, condition: 'GOOD' }],
      fulfilmentMethod: 'DROP_OFF',
      status: 'CREATED',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    });
    harness.db.seedItem({
      PK: 'DONATION#D-VERIFIED',
      SK: 'META',
      donationId: 'D-VERIFIED',
      donorId: 'donor-1',
      centerId: 'C101',
      items: [{ itemType: 'BLANKET', quantity: 10, condition: 'GOOD' }],
      fulfilmentMethod: 'DROP_OFF',
      status: 'VERIFIED',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    });
    harness.db.seedItem({
      PK: 'DONATION#D-REJ',
      SK: 'META',
      donationId: 'D-REJ',
      donorId: 'donor-1',
      items: [{ itemType: 'BLANKET', quantity: 5, condition: 'FAIR' }],
      fulfilmentMethod: 'DROP_OFF',
      status: 'REJECTED',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    });
    harness.db.seedItem({
      PK: 'DONATION#D-OTHER-CENTRE',
      SK: 'META',
      donationId: 'D-OTHER-CENTRE',
      donorId: 'donor-1',
      centerId: 'C102',
      items: [{ itemType: 'BLANKET', quantity: 10, condition: 'GOOD' }],
      acceptedItems: [{ itemType: 'BLANKET', quantity: 10, condition: 'GOOD' }],
      fulfilmentMethod: 'DROP_OFF',
      status: 'ADDED_TO_INVENTORY',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    });
    harness.db.seedItem({
      PK: 'DONATION#D-OK',
      SK: 'META',
      donationId: 'D-OK',
      donorId: 'donor-1',
      centerId: 'C101',
      items: [{ itemType: 'BLANKET', quantity: 10, condition: 'GOOD' }],
      acceptedItems: [{ itemType: 'BLANKET', quantity: 7, condition: 'GOOD' }],
      fulfilmentMethod: 'DROP_OFF',
      status: 'ADDED_TO_INVENTORY',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    });

    const opToken = await harness.signToken('CENTRE_OPERATOR', 'op-1', {
      'custom:centerId': 'C101',
    });

    // Insufficient inventory
    const tooMuch = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${opToken}`)
      .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 25 });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_INVENTORY');

    // Missing donation
    const missingDon = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${opToken}`)
      .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 5, donationId: 'D-NONE' });
    expect(missingDon.status).toBe(404);

    // Non-stock-eligible states (CREATED, VERIFIED, REJECTED) rejected
    for (const badId of ['D-CREATED', 'D-VERIFIED', 'D-REJ']) {
      const res = await request(harness.app)
        .post('/api/v1/bundles')
        .set('Authorization', `Bearer ${opToken}`)
        .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 5, donationId: badId });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('STATE_CONFLICT');
    }

    const adminToken = await harness.signToken('ADMIN', 'admin-1');

    // Wrong centre: C101-scoped operator cannot inspect C102 donation (403); ADMIN hits STATE_CONFLICT (409)
    const wrongCentreOp = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${opToken}`)
      .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 5, donationId: 'D-OTHER-CENTRE' });
    expect(wrongCentreOp.status).toBe(403);

    const wrongCentreAdmin = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 5, donationId: 'D-OTHER-CENTRE' });
    expect(wrongCentreAdmin.status).toBe(409);
    expect(wrongCentreAdmin.body.error.code).toBe('STATE_CONFLICT');

    // Exceeds verified accepted quantity (7 accepted vs 8 requested)
    const exceedsAccepted = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${opToken}`)
      .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 8, donationId: 'D-OK' });
    expect(exceedsAccepted.status).toBe(422);

    // Valid ADDED_TO_INVENTORY donation within accepted quantity
    const okRes = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${opToken}`)
      .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 7, donationId: 'D-OK' });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.donationId).toBe('D-OK');
  });

  it('enforces RBAC, centre existence, and centre operator restrictions on create and list', async () => {
    seedCentreWithStock('C101', { operatorUserIds: ['op-assigned'], blankets: 30 });
    seedCentreWithStock('C-INACTIVE', { status: 'INACTIVE', blankets: 30 });

    const unauth = await request(harness.app).get('/api/v1/centres/C101/bundles');
    expect(unauth.status).toBe(401);

    for (const role of ['DONOR', 'SHELTER_OPERATOR', 'VOLUNTEER'] as const) {
      const token = await harness.signToken(role);
      const postRes = await request(harness.app)
        .post('/api/v1/bundles')
        .set('Authorization', `Bearer ${token}`)
        .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 5 });
      expect(postRes.status).toBe(403);

      const getRes = await request(harness.app)
        .get('/api/v1/centres/C101/bundles')
        .set('Authorization', `Bearer ${token}`);
      expect(getRes.status).toBe(403);
    }

    // Wrong operator (not in operatorUserIds and no custom:centerId)
    const wrongOp = await harness.signToken('CENTRE_OPERATOR', 'op-other');
    expect(
      (
        await request(harness.app)
          .post('/api/v1/bundles')
          .set('Authorization', `Bearer ${wrongOp}`)
          .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 5 })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(harness.app)
          .get('/api/v1/centres/C101/bundles')
          .set('Authorization', `Bearer ${wrongOp}`)
      ).status,
    ).toBe(403);

    // Operator without custom:centerId on a centre with no operatorUserIds -> 403 (strict)
    seedCentreWithStock('C-UNASSIGNED', { blankets: 30 });
    expect(
      (
        await request(harness.app)
          .post('/api/v1/bundles')
          .set('Authorization', `Bearer ${wrongOp}`)
          .send({ centerId: 'C-UNASSIGNED', itemType: 'BLANKET', quantity: 5 })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(harness.app)
          .get('/api/v1/centres/C-UNASSIGNED/bundles')
          .set('Authorization', `Bearer ${wrongOp}`)
      ).status,
    ).toBe(403);

    // Matching custom:centerId claim grants access even without operatorUserIds
    const claimOp = await harness.signToken('CENTRE_OPERATOR', 'op-claim', {
      'custom:centerId': 'C-UNASSIGNED',
    });
    expect(
      (
        await request(harness.app)
          .post('/api/v1/bundles')
          .set('Authorization', `Bearer ${claimOp}`)
          .send({ centerId: 'C-UNASSIGNED', itemType: 'BLANKET', quantity: 5 })
      ).status,
    ).toBe(201);

    // Mismatched custom:centerId claim
    const wrongClaimOp = await harness.signToken('CENTRE_OPERATOR', 'op-assigned', {
      'custom:centerId': 'C999',
    });
    expect(
      (
        await request(harness.app)
          .get('/api/v1/centres/C101/bundles')
          .set('Authorization', `Bearer ${wrongClaimOp}`)
      ).status,
    ).toBe(403);

    // Inactive centre
    const adminToken = await harness.signToken('ADMIN');
    const opAssigned = await harness.signToken('CENTRE_OPERATOR', 'op-assigned');
    expect(
      (
        await request(harness.app)
          .post('/api/v1/bundles')
          .set('Authorization', `Bearer ${opAssigned}`)
          .send({ centerId: 'C-INACTIVE', itemType: 'BLANKET', quantity: 5 })
      ).status,
    ).toBe(403);

    // Missing centre
    expect(
      (
        await request(harness.app)
          .post('/api/v1/bundles')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ centerId: 'C-MISSING', itemType: 'BLANKET', quantity: 5 })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(harness.app)
          .get('/api/v1/centres/C-MISSING/bundles')
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(404);

    // Validation errors
    const badBody = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ centerId: 'C101', itemType: 'SLEEPING_BAG', quantity: 0 });
    expect(badBody.status).toBe(422);
    expect(badBody.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects tampered or cross-centre pagination cursors with 400 BAD_REQUEST', async () => {
    seedCentreWithStock('C101', { blankets: 40 });
    const adminToken = await harness.signToken('ADMIN', 'admin-1');

    const tamperedCursor = encodeCursor({
      PK: 'BUNDLE#B-OTHER',
      SK: 'META',
      GSI1PK: 'CENTER#C102#BUNDLES',
      GSI1SK: 'BUNDLE#2026-12-18T00:00:00.000Z#B-OTHER',
    });

    const tamperedRes = await request(harness.app)
      .get(`/api/v1/centres/C101/bundles?cursor=${encodeURIComponent(tamperedCursor!)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tamperedRes.status).toBe(400);
    expect(tamperedRes.body.error.code).toBe('BAD_REQUEST');

    const invalidRes = await request(harness.app)
      .get('/api/v1/centres/C101/bundles?cursor=not-valid-base64-json')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe('BAD_REQUEST');
  });

  it('aborts transaction atomically without orphaned bundle or QR records on TOCTOU stock/centre changes', async () => {
    seedCentreWithStock('C101', { blankets: 20 });
    const adminToken = await harness.signToken('ADMIN', 'admin-1');

    // Simulate concurrent stock reduction right as transactWrite executes
    const origTransact = harness.db.transactWrite.bind(harness.db);
    const spyStockRace = vi.spyOn(harness.db, 'transactWrite').mockImplementationOnce(async (items) => {
      await harness.db.updateItem(
        { PK: 'CENTER#C101', SK: 'STOCK#BLANKET' },
        {
          UpdateExpression: 'SET available = :avail, reserved = :res',
          ExpressionAttributeValues: { ':avail': 5, ':res': 15 },
        },
      );
      return origTransact(items);
    });

    try {
      const raceRes = await request(harness.app)
        .post('/api/v1/bundles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 15 });
      expect(raceRes.status).toBe(409);
      expect(raceRes.body.error.code).toBe('INSUFFICIENT_INVENTORY');
      expect(
        harness.db.inspectAll().filter((i) => i.entityType === 'BUNDLE' || i.entityType === 'BUNDLE_QR_TOKEN'),
      ).toHaveLength(0);
    } finally {
      spyStockRace.mockRestore();
    }

    // Simulate centre deactivation right as transactWrite executes
    const spyCentreRace = vi.spyOn(harness.db, 'transactWrite').mockImplementationOnce(async (items) => {
      await harness.db.updateItem(
        { PK: 'CENTER#C101', SK: 'PROFILE' },
        {
          UpdateExpression: 'SET #status = :inactive',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':inactive': 'INACTIVE' },
        },
      );
      return origTransact(items);
    });

    try {
      const inactiveRes = await request(harness.app)
        .post('/api/v1/bundles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 5 });
      expect(inactiveRes.status).toBe(403);
      expect(
        harness.db.inspectAll().filter((i) => i.entityType === 'BUNDLE' || i.entityType === 'BUNDLE_QR_TOKEN'),
      ).toHaveLength(0);
    } finally {
      spyCentreRace.mockRestore();
    }
  });

  it('prevents concurrent POST /bundles requests from exceeding available stock', async () => {
    seedCentreWithStock('C101', { blankets: 20 });
    const adminToken = await harness.signToken('ADMIN', 'admin-1');

    // Two concurrent requests each asking for 15 out of 20 available blankets
    const [r1, r2] = await Promise.all([
      request(harness.app)
        .post('/api/v1/bundles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 15 }),
      request(harness.app)
        .post('/api/v1/bundles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 15 }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const conflict = r1.status === 409 ? r1 : r2;
    expect(conflict.body.error.code).toBe('INSUFFICIENT_INVENTORY');

    const stock = harness.db.inspectItem('CENTER#C101', 'STOCK#BLANKET');
    expect(stock?.available).toBe(20);
    expect(stock?.bundledQuantity).toBe(15);
    expect(stock?.totalReceived).toBe(20);

    // Remaining 5 unbundled units can still be bundled, 1 more fails
    const exactFit = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 5 });
    expect(exactFit.status).toBe(201);

    const updatedStock = harness.db.inspectItem('CENTER#C101', 'STOCK#BLANKET');
    expect(updatedStock?.bundledQuantity).toBe(20);

    const overCap = await request(harness.app)
      .post('/api/v1/bundles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ centerId: 'C101', itemType: 'BLANKET', quantity: 1 });
    expect(overCap.status).toBe(409);
    expect(overCap.body.error.code).toBe('INSUFFICIENT_INVENTORY');
  });
});
