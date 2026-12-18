import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestHarness, type TestHarness } from '../helpers/testApp';

describe('Volunteers Module Integration Tests', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  beforeEach(() => {
    harness.db.clear();
  });

  it('allows volunteer to upsert profile and toggle AVAILABLE (updates GSI3) and OFFLINE (removes GSI3)', async () => {
    const volToken = await harness.signToken('VOLUNTEER', 'vol-101');

    const profileRes = await request(harness.app)
      .put('/api/v1/volunteers/profile')
      .set('Authorization', `Bearer ${volToken}`)
      .send({
        name: 'Ravi Kumar',
        location: 'Kankarbagh, Patna',
        latitude: 25.5941,
        longitude: 85.1376,
        vehicleType: 'VAN',
        carryingCapacity: 120,
      });

    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.volunteerId).toBe('vol-101');
    expect(profileRes.body.data.availability).toBe('OFFLINE');

    // Set AVAILABLE -> populates GSI3PK / GSI3SK
    const availRes = await request(harness.app)
      .patch('/api/v1/volunteers/status')
      .set('Authorization', `Bearer ${volToken}`)
      .send({
        status: 'AVAILABLE',
        latitude: 25.5941,
        longitude: 85.1376,
      });

    expect(availRes.status).toBe(200);
    expect(availRes.body.data.availability).toBe('AVAILABLE');

    const storedAvail = harness.db.inspectItem('VOLUNTEER#vol-101', 'PROFILE');
    expect(storedAvail?.GSI3PK).toBe('VOLUNTEER#AVAILABLE');
    expect(String(storedAvail?.GSI3SK)).toMatch(/^[0-9a-z]{5}#vol-101$/);

    // Set OFFLINE -> removes GSI3PK / GSI3SK
    const offlineRes = await request(harness.app)
      .patch('/api/v1/volunteers/status')
      .set('Authorization', `Bearer ${volToken}`)
      .send({ status: 'OFFLINE' });

    expect(offlineRes.status).toBe(200);
    expect(offlineRes.body.data.availability).toBe('OFFLINE');

    const storedOffline = harness.db.inspectItem('VOLUNTEER#vol-101', 'PROFILE');
    expect(storedOffline?.GSI3PK).toBeUndefined();
    expect(storedOffline?.GSI3SK).toBeUndefined();
  });

  it('prevents a volunteer from viewing or updating another volunteer profile and rejects invalid status', async () => {
    const vol1Token = await harness.signToken('VOLUNTEER', 'vol-1');
    const vol2Token = await harness.signToken('VOLUNTEER', 'vol-2');
    const donorToken = await harness.signToken('DONOR', 'donor-1');

    await request(harness.app)
      .put('/api/v1/volunteers/profile')
      .set('Authorization', `Bearer ${vol1Token}`)
      .send({
        name: 'Volunteer One',
        location: 'Patna',
        latitude: 25.6,
        longitude: 85.1,
        vehicleType: 'CAR',
        carryingCapacity: 60,
      });

    // Volunteer 2 cannot view Volunteer 1's profile
    const crossRead = await request(harness.app)
      .get('/api/v1/volunteers/vol-1')
      .set('Authorization', `Bearer ${vol2Token}`);
    expect(crossRead.status).toBe(403);

    // Invalid status rejected
    const badStatus = await request(harness.app)
      .patch('/api/v1/volunteers/status')
      .set('Authorization', `Bearer ${vol1Token}`)
      .send({ status: 'BUSY' });
    expect(badStatus.status).toBe(422);

    // Non-volunteer role rejected
    const donorDenied = await request(harness.app)
      .patch('/api/v1/volunteers/status')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ status: 'AVAILABLE', latitude: 25.6, longitude: 85.1 });
    expect(donorDenied.status).toBe(403);
  });
});
