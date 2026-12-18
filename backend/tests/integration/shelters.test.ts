import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestHarness, type TestHarness } from '../helpers/testApp';

describe('Shelters & Requests Module Integration Tests', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  beforeEach(() => {
    harness.db.clear();
  });

  async function registerShelter(token: string, name = 'North Shelter') {
    const res = await request(harness.app)
      .post('/api/v1/shelters')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name,
        location: 'Sector 4, Patna',
        latitude: 25.601,
        longitude: 85.141,
        contact: { contactPerson: 'Asha Devi', phone: '+91-9876543210' },
      });
    expect(res.status).toBe(201);
    return res.body.data.shelterId as string;
  }

  it('allows authorized shelter operator to register shelter, create request, and reject invalid urgency/quantity', async () => {
    const shToken = await harness.signToken('SHELTER_OPERATOR', 'sh-op-1');
    const shelterId = await registerShelter(shToken);

    const badUrgency = await request(harness.app)
      .post(`/api/v1/shelters/${shelterId}/requests`)
      .set('Authorization', `Bearer ${shToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 20 }],
        urgency: 'SUPER_URGENT',
      });
    expect(badUrgency.status).toBe(422);

    const badQty = await request(harness.app)
      .post(`/api/v1/shelters/${shelterId}/requests`)
      .set('Authorization', `Bearer ${shToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: -5 }],
        urgency: 'HIGH',
      });
    expect(badQty.status).toBe(422);

    const reqRes = await request(harness.app)
      .post(`/api/v1/shelters/${shelterId}/requests`)
      .set('Authorization', `Bearer ${shToken}`)
      .send({
        items: [
          { itemType: 'BLANKET', quantity: 50 },
          { itemType: 'JACKET', quantity: 20 },
        ],
        urgency: 'CRITICAL',
        notes: 'Urgent winter relief requirement',
      });

    expect(reqRes.status).toBe(201);
    expect(reqRes.body.data.status).toBe('OPEN');
    expect(reqRes.body.data.items[0].outstandingQuantity).toBe(50);
  });

  it('prevents a shelter operator from modifying or cancelling another shelter request', async () => {
    const sh1Token = await harness.signToken('SHELTER_OPERATOR', 'sh-op-1');
    const sh2Token = await harness.signToken('SHELTER_OPERATOR', 'sh-op-2');

    const shelter1Id = await registerShelter(sh1Token, 'Shelter One');
    const created = await request(harness.app)
      .post(`/api/v1/shelters/${shelter1Id}/requests`)
      .set('Authorization', `Bearer ${sh1Token}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 30 }],
        urgency: 'HIGH',
      });
    const requestId = created.body.data.requestId;

    const patchDenied = await request(harness.app)
      .patch(`/api/v1/requests/${requestId}`)
      .set('Authorization', `Bearer ${sh2Token}`)
      .send({ urgency: 'CRITICAL' });
    expect(patchDenied.status).toBe(403);

    const cancelDenied = await request(harness.app)
      .post(`/api/v1/requests/${requestId}/cancel`)
      .set('Authorization', `Bearer ${sh2Token}`)
      .send({ reason: 'Unauthorized attempt' });
    expect(cancelDenied.status).toBe(403);
  });

  it('queries open requests through GSI1 ordered CRITICAL > HIGH > MEDIUM > LOW with pagination', async () => {
    const shToken = await harness.signToken('SHELTER_OPERATOR', 'sh-op-1');
    const volunteerToken = await harness.signToken('VOLUNTEER', 'vol-1');
    const donorToken = await harness.signToken('DONOR', 'donor-1');

    const shelterId = await registerShelter(shToken);

    // Create requests out of priority order
    for (const urgency of ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const) {
      const r = await request(harness.app)
        .post(`/api/v1/shelters/${shelterId}/requests`)
        .set('Authorization', `Bearer ${shToken}`)
        .send({
          items: [{ itemType: 'BLANKET', quantity: 10 }],
          urgency,
        });
      expect(r.status).toBe(201);
    }

    // DONOR cannot query operational open requests
    const donorDenied = await request(harness.app)
      .get('/api/v1/requests/open')
      .set('Authorization', `Bearer ${donorToken}`);
    expect(donorDenied.status).toBe(403);

    // Page 1 (limit=2) -> CRITICAL, HIGH
    const page1 = await request(harness.app)
      .get('/api/v1/requests/open?limit=2')
      .set('Authorization', `Bearer ${volunteerToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.map((r: { urgency: string }) => r.urgency)).toEqual([
      'CRITICAL',
      'HIGH',
    ]);
    expect(page1.body.nextCursor).toBeTruthy();

    // Page 2 (limit=2) -> MEDIUM, LOW
    const page2 = await request(harness.app)
      .get(`/api/v1/requests/open?limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`)
      .set('Authorization', `Bearer ${volunteerToken}`);
    expect(page2.status).toBe(200);
    expect(page2.body.data.map((r: { urgency: string }) => r.urgency)).toEqual([
      'MEDIUM',
      'LOW',
    ]);

    // Filter by itemType=BLANKET returns matching open requests
    const filtered = await request(harness.app)
      .get('/api/v1/requests/open?itemType=BLANKET&urgency=CRITICAL')
      .set('Authorization', `Bearer ${volunteerToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.data[0].urgency).toBe('CRITICAL');
  });

  it('updates requests, cancels while preserving historical data, and rejects duplicate cancellation', async () => {
    const shToken = await harness.signToken('SHELTER_OPERATOR', 'sh-op-1');
    const adminToken = await harness.signToken('ADMIN', 'admin-1');
    const shelterId = await registerShelter(shToken);

    const created = await request(harness.app)
      .post(`/api/v1/shelters/${shelterId}/requests`)
      .set('Authorization', `Bearer ${shToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 40 }],
        urgency: 'MEDIUM',
      });
    const requestId = created.body.data.requestId;

    // Update quantity and urgency
    const updated = await request(harness.app)
      .patch(`/api/v1/requests/${requestId}`)
      .set('Authorization', `Bearer ${shToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 60 }],
        urgency: 'CRITICAL',
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data.urgency).toBe('CRITICAL');
    expect(updated.body.data.items[0].outstandingQuantity).toBe(60);

    // Cancel request
    const cancelled = await request(harness.app)
      .post(`/api/v1/requests/${requestId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Need met locally' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    expect(cancelled.body.data.cancelledBy).toBe('admin-1');

    // Duplicate cancellation returns 409
    const duplicateCancel = await request(harness.app)
      .post(`/api/v1/requests/${requestId}/cancel`)
      .set('Authorization', `Bearer ${shToken}`)
      .send({ reason: 'Second attempt' });
    expect(duplicateCancel.status).toBe(409);
    expect(duplicateCancel.body.error.code).toBe('STATE_CONFLICT');

    // Historical record still exists in DynamoDB, but GSI1 attributes were removed
    const stored = harness.db.inspectItem(`SHELTER#${shelterId}`, `REQUEST#${requestId}`);
    expect(stored).not.toBeNull();
    expect(stored?.status).toBe('CANCELLED');
    expect(stored?.GSI1PK).toBeUndefined();
    expect(stored?.GSI1SK).toBeUndefined();

    const openRes = await request(harness.app)
      .get('/api/v1/requests/open')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(openRes.body.data).toHaveLength(0);
  });
});
