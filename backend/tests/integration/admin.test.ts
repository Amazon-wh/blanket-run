import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestHarness, type TestHarness } from '../helpers/testApp';

describe('Admin Map Data Integration Tests', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  beforeEach(() => {
    harness.db.clear();
  });

  it('rejects unauthenticated and non-admin requests to GET /api/v1/admin/map-data', async () => {
    const unauth = await request(harness.app).get('/api/v1/admin/map-data');
    expect(unauth.status).toBe(401);

    const donorToken = await harness.signToken('DONOR', 'donor-1');
    const donorRes = await request(harness.app)
      .get('/api/v1/admin/map-data')
      .set('Authorization', `Bearer ${donorToken}`);
    expect(donorRes.status).toBe(403);

    const volToken = await harness.signToken('VOLUNTEER', 'vol-1');
    const volRes = await request(harness.app)
      .get('/api/v1/admin/map-data')
      .set('Authorization', `Bearer ${volToken}`);
    expect(volRes.status).toBe(403);
  });

  it('returns active centres with inventory and open requests for ADMIN', async () => {
    harness.db.seedItem({
      PK: 'CENTER#C101',
      SK: 'PROFILE',
      GSI1PK: 'CENTER#ACTIVE',
      GSI1SK: 'CENTER#C101',
      entityType: 'CENTER',
      centerId: 'C101',
      name: 'Patna Central Hub',
      location: 'Patna Junction',
      latitude: 25.5941,
      longitude: 85.1376,
      geohash: 'tu9s7',
      status: 'ACTIVE',
      updatedAt: '2026-12-20T00:00:00.000Z',
    });
    harness.db.seedItem({
      PK: 'CENTER#C101',
      SK: 'STOCK#BLANKET',
      entityType: 'CENTER_STOCK',
      centerId: 'C101',
      itemType: 'BLANKET',
      totalReceived: 50,
      available: 40,
      reserved: 5,
      pickedUp: 3,
      delivered: 2,
      updatedAt: '2026-12-20T00:00:00.000Z',
    });

    const shToken = await harness.signToken('SHELTER_OPERATOR', 'sh-op-1');
    const shelterRes = await request(harness.app)
      .post('/api/v1/shelters')
      .set('Authorization', `Bearer ${shToken}`)
      .send({
        name: 'Gandhi Maidan Shelter',
        location: 'Patna',
        latitude: 25.61,
        longitude: 85.14,
      });
    const shelterId = shelterRes.body.data.shelterId as string;

    await request(harness.app)
      .post(`/api/v1/shelters/${shelterId}/requests`)
      .set('Authorization', `Bearer ${shToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 20 }],
        urgency: 'CRITICAL',
      });

    const adminToken = await harness.signToken('ADMIN', 'admin-1');
    const res = await request(harness.app)
      .get('/api/v1/admin/map-data')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.centres).toHaveLength(1);
    expect(res.body.data.centres[0].inventory[0].available).toBe(40);
    expect(res.body.data.openRequests).toHaveLength(1);
    expect(res.body.data.openRequests[0].urgency).toBe('CRITICAL');
  });
});
