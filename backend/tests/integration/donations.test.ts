import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestHarness, type TestHarness } from '../helpers/testApp';

describe('Donations Module Integration Tests', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  beforeEach(() => {
    harness.db.clear();
  });

  it('allows DONOR to create a valid donation and list own donations', async () => {
    const donorToken = await harness.signToken('DONOR', 'donor-1');

    const createRes = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [
          { itemType: 'BLANKET', quantity: 10, condition: 'GOOD' },
          { itemType: 'JACKET', quantity: 5, condition: 'NEW' },
        ],
        fulfilmentMethod: 'PICKUP',
        pickupLocation: { latitude: 25.5941, longitude: 85.1376 },
        photos: [{ objectKey: 'donations/donor-1/bag1.jpg', contentType: 'image/jpeg' }],
        notes: 'Packed in labelled bags',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);
    expect(createRes.body.data.donorId).toBe('donor-1');
    expect(createRes.body.data.status).toBe('CREATED');
    expect(createRes.body.data.donationId).toBeTruthy();

    const myRes = await request(harness.app)
      .get('/api/v1/donations/my')
      .set('Authorization', `Bearer ${donorToken}`);

    expect(myRes.status).toBe(200);
    expect(myRes.body.data).toHaveLength(1);
    expect(myRes.body.data[0].donationId).toBe(createRes.body.data.donationId);
  });

  it('rejects invalid item type and zero/negative quantities with 422', async () => {
    const donorToken = await harness.signToken('DONOR', 'donor-1');

    const badTypeRes = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'SHOES', quantity: 5, condition: 'GOOD' }],
        fulfilmentMethod: 'DROP_OFF',
      });
    expect(badTypeRes.status).toBe(422);
    expect(badTypeRes.body.error.code).toBe('VALIDATION_ERROR');

    const zeroQtyRes = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 0, condition: 'GOOD' }],
        fulfilmentMethod: 'DROP_OFF',
      });
    expect(zeroQtyRes.status).toBe(422);
    expect(zeroQtyRes.body.error.code).toBe('VALIDATION_ERROR');

    const negQtyRes = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: -3, condition: 'GOOD' }],
        fulfilmentMethod: 'DROP_OFF',
      });
    expect(negQtyRes.status).toBe(422);
  });

  it('prevents a donor from viewing another donor donation', async () => {
    const donor1 = await harness.signToken('DONOR', 'donor-1');
    const donor2 = await harness.signToken('DONOR', 'donor-2');

    const createRes = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donor1}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 4, condition: 'NEW' }],
        fulfilmentMethod: 'DROP_OFF',
      });
    const donationId = createRes.body.data.donationId;

    const getRes = await request(harness.app)
      .get(`/api/v1/donations/${donationId}`)
      .set('Authorization', `Bearer ${donor2}`);

    expect(getRes.status).toBe(403);
    expect(getRes.body.error.code).toBe('FORBIDDEN');
  });

  it('allows CENTRE_OPERATOR to verify an eligible donation atomically into inventory and rejects unauthorized roles', async () => {
    const donorToken = await harness.signToken('DONOR', 'donor-1');
    const operatorToken = await harness.signToken('CENTRE_OPERATOR', 'op-1', {
      'custom:centerId': 'C101',
    });
    const volunteerToken = await harness.signToken('VOLUNTEER', 'vol-1');
    const shelterToken = await harness.signToken('SHELTER_OPERATOR', 'sh-1');

    const createRes = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 10, condition: 'GOOD' }],
        fulfilmentMethod: 'DROP_OFF',
      });
    const donationId = createRes.body.data.donationId;

    // Unauthorized roles cannot verify
    for (const token of [donorToken, volunteerToken, shelterToken]) {
      const denied = await request(harness.app)
        .post(`/api/v1/donations/${donationId}/verify`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          centerId: 'C101',
          acceptedItems: [{ itemType: 'BLANKET', quantity: 10, condition: 'GOOD' }],
          rejectedItems: [],
        });
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('FORBIDDEN');
    }

    // Authorized centre operator verifies
    const verifyRes = await request(harness.app)
      .post(`/api/v1/donations/${donationId}/verify`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        centerId: 'C101',
        acceptedItems: [{ itemType: 'BLANKET', quantity: 10, condition: 'GOOD' }],
        rejectedItems: [],
        verificationNotes: 'Physical quantity checked',
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.donation.status).toBe('ADDED_TO_INVENTORY');
    expect(verifyRes.body.data.movements).toHaveLength(1);
    expect(verifyRes.body.data.movements[0].movementType).toBe('DONATION_RECEIVED');

    // Inventory reflects verified donation
    const invRes = await request(harness.app)
      .get('/api/v1/centres/C101/inventory')
      .set('Authorization', `Bearer ${operatorToken}`);

    expect(invRes.status).toBe(200);
    expect(invRes.body.data.items).toEqual([
      expect.objectContaining({
        centerId: 'C101',
        itemType: 'BLANKET',
        totalReceived: 10,
        available: 10,
        reserved: 0,
        pickedUp: 0,
        delivered: 0,
      }),
    ]);
  });

  it('rejects duplicate verification and prevents concurrent verification from adding stock twice', async () => {
    const donorToken = await harness.signToken('DONOR', 'donor-1');
    const operatorToken = await harness.signToken('CENTRE_OPERATOR', 'op-1');

    const createRes = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'JACKET', quantity: 8, condition: 'NEW' }],
        fulfilmentMethod: 'DROP_OFF',
      });
    const donationId = createRes.body.data.donationId;

    const payload = {
      centerId: 'C101',
      acceptedItems: [{ itemType: 'JACKET', quantity: 8, condition: 'NEW' }],
      rejectedItems: [],
    };

    // Concurrent verification race
    const [r1, r2] = await Promise.all([
      request(harness.app)
        .post(`/api/v1/donations/${donationId}/verify`)
        .set('Authorization', `Bearer ${operatorToken}`)
        .send(payload),
      request(harness.app)
        .post(`/api/v1/donations/${donationId}/verify`)
        .set('Authorization', `Bearer ${operatorToken}`)
        .send(payload),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const conflictRes = r1.status === 409 ? r1 : r2;
    expect(conflictRes.body.error.code).toBe('STATE_CONFLICT');

    // Subsequent duplicate verification also returns 409
    const r3 = await request(harness.app)
      .post(`/api/v1/donations/${donationId}/verify`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send(payload);
    expect(r3.status).toBe(409);

    // Stock added only once (8, not 16)
    const invRes = await request(harness.app)
      .get('/api/v1/centres/C101/inventory')
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(invRes.body.data.items[0].available).toBe(8);
    expect(invRes.body.data.items[0].totalReceived).toBe(8);
  });

  it('handles partial acceptance and full rejection cleanly and rejects invalid state transitions with 409', async () => {
    const donorToken = await harness.signToken('DONOR', 'donor-1');
    const operatorToken = await harness.signToken('CENTRE_OPERATOR', 'op-1');

    // Partial acceptance
    const d1 = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 10, condition: 'FAIR' }],
        fulfilmentMethod: 'DROP_OFF',
      });
    const id1 = d1.body.data.donationId;

    const partialRes = await request(harness.app)
      .post(`/api/v1/donations/${id1}/verify`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        centerId: 'C101',
        acceptedItems: [{ itemType: 'BLANKET', quantity: 7, condition: 'FAIR' }],
        rejectedItems: [{ itemType: 'BLANKET', quantity: 3, reason: 'Damaged' }],
      });

    expect(partialRes.status).toBe(200);
    expect(partialRes.body.data.donation.status).toBe('ADDED_TO_INVENTORY');
    expect(partialRes.body.data.movements[0].quantity).toBe(7);

    // Invalid state transition after ADDED_TO_INVENTORY returns 409 STATE_CONFLICT
    const invalidTransition = await request(harness.app)
      .patch(`/api/v1/donations/${id1}/status`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ status: 'CREATED' });
    expect(invalidTransition.status).toBe(409);
    expect(invalidTransition.body.error.code).toBe('STATE_CONFLICT');

    // Full rejection (0 accepted -> REJECTED, no inventory increment)
    const d2 = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'JACKET', quantity: 4, condition: 'FAIR' }],
        fulfilmentMethod: 'DROP_OFF',
      });
    const id2 = d2.body.data.donationId;

    const rejectRes = await request(harness.app)
      .post(`/api/v1/donations/${id2}/verify`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        centerId: 'C101',
        acceptedItems: [],
        rejectedItems: [{ itemType: 'JACKET', quantity: 4, reason: 'Soiled' }],
      });

    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.donation.status).toBe('REJECTED');
    expect(rejectRes.body.data.movements).toHaveLength(0);

    const invRes = await request(harness.app)
      .get('/api/v1/centres/C101/inventory')
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(invRes.body.data.items).toHaveLength(1); // Only BLANKET 7 exists
    expect(invRes.body.data.items[0].available).toBe(7);
  });

  it('enforces role-based donation status transitions across the lifecycle', async () => {
    const donorToken = await harness.signToken('DONOR', 'donor-1');
    const volunteerToken = await harness.signToken('VOLUNTEER', 'vol-1');
    const operatorToken = await harness.signToken('CENTRE_OPERATOR', 'op-1');

    const created = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 6, condition: 'GOOD' }],
        fulfilmentMethod: 'PICKUP',
        pickupLocation: { latitude: 25.59, longitude: 85.13 },
      });
    const id = created.body.data.donationId;

    // Donor cannot jump to VERIFIED
    const donorVerifyAttempt = await request(harness.app)
      .patch(`/api/v1/donations/${id}/status`)
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ status: 'VERIFIED' });
    expect(donorVerifyAttempt.status).toBe(409);

    // Operator schedules pickup
    const scheduled = await request(harness.app)
      .patch(`/api/v1/donations/${id}/status`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ status: 'PICKUP_SCHEDULED', centerId: 'C101' });
    expect(scheduled.status).toBe(200);
    expect(scheduled.body.data.status).toBe('PICKUP_SCHEDULED');

    // Volunteer marks COLLECTED
    const collected = await request(harness.app)
      .patch(`/api/v1/donations/${id}/status`)
      .set('Authorization', `Bearer ${volunteerToken}`)
      .send({ status: 'COLLECTED' });
    expect(collected.status).toBe(200);
    expect(collected.body.data.status).toBe('COLLECTED');
  });
});
