import { PutObjectCommand } from '@aws-sdk/client-s3';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DynamoRepository } from '../../src/config/dynamodb';
import { DonationsRepository } from '../../src/modules/donations/donations.repository';
import { DonationPhotoOverviewProcessor } from '../../src/modules/donations/photo-overview.service';
import { EventIdempotencyStore } from '../../src/modules/events/events.idempotency';
import { DOMAIN_EVENT_VERSION } from '../../src/modules/events/events.types';
import { createTestHarness, type TestHarness } from '../helpers/testApp';

describe('Donations Module Integration Tests', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  beforeEach(() => {
    harness.db.clear();
    harness.s3Objects.clear();
    harness.s3Tags.clear();
    harness.missingS3Keys.clear();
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
        photos: [
          { objectKey: 'donations/donor-1/bag1.jpg', contentType: 'image/jpeg' },
          { objectKey: 'donations/donor-1/bag2.jpg', contentType: 'image/jpeg' },
        ],
        notes: 'Packed in labelled bags',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);
    expect(createRes.body.data.donorId).toBe('donor-1');
    expect(createRes.body.data.status).toBe('CREATED');
    expect(createRes.body.data.donationId).toBeTruthy();
    expect(harness.s3Tags.get('donations/donor-1/bag1.jpg')).toBe('attached');
    expect(harness.s3Tags.get('donations/donor-1/bag2.jpg')).toBe('attached');
    expect(createRes.body.data.items).toHaveLength(2);
    const gallery = await request(harness.app)
      .get(`/api/v1/donations/${createRes.body.data.donationId}/photos`)
      .set('Authorization', `Bearer ${donorToken}`)
      .expect(200);
    expect(gallery.body.data).toEqual([expect.stringContaining('bag1.jpg'), expect.stringContaining('bag2.jpg')]);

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

  it('requires photos and restricts read links to the donation workflow', async () => {
    const donor = await harness.signToken('DONOR', 'donor-1');
    const otherDonor = await harness.signToken('DONOR', 'donor-2');
    const centre = await harness.signToken('CENTRE_OPERATOR', 'op-1', { 'custom:centerId': 'C101' });
    const otherCentre = await harness.signToken('CENTRE_OPERATOR', 'op-2', { 'custom:centerId': 'C102' });
    const volunteer = await harness.signToken('VOLUNTEER', 'vol-1');
    const payload = {
      items: [{ itemType: 'BLANKET', quantity: 4, condition: 'GOOD' }],
      fulfilmentMethod: 'PICKUP',
      pickupLocation: { latitude: 25.59, longitude: 85.13 },
      pickupLabel: 'Patna Junction',
    };
    const create = (photos?: Array<{ objectKey: string }>) => request(harness.app)
      .post('/api/v1/donations').set('Authorization', `Bearer ${donor}`).send({ ...payload, photos });
    expect((await create()).status).toBe(422);
    expect((await create([])).status).toBe(422);
    const created = await create([{ objectKey: 'donations/donor-1/bag1.jpg' }]);
    expect(created.status).toBe(201);
    expect(created.body.data.pickupLabel).toBe('Patna Junction');
    const id = created.body.data.donationId;
    await request(harness.app).patch(`/api/v1/donations/${id}/status`)
      .set('Authorization', `Bearer ${centre}`).send({ status: 'PICKUP_SCHEDULED', centerId: 'C101' }).expect(200);
    const gallery = (token: string) => request(harness.app).get(`/api/v1/donations/${id}/photos`)
      .set('Authorization', `Bearer ${token}`);
    for (const allowed of [donor, centre]) {
      const photos = await gallery(allowed).expect(200);
      expect(photos.body.data[0]).toContain('bag1.jpg');
      expect(photos.headers['cache-control']).toContain('no-store');
    }
    for (const denied of [otherDonor, otherCentre, volunteer]) await gallery(denied).expect(403);
  });

  it('generates an overview from a submitted donation and exposes it only to authorized staff', async () => {
    const donor = await harness.signToken('DONOR', 'donor-1');
    const centre = await harness.signToken('CENTRE_OPERATOR', 'centre-1', { 'custom:centerId': 'C101' });
    const otherCentre = await harness.signToken('CENTRE_OPERATOR', 'centre-2', { 'custom:centerId': 'C102' });
    const key = 'donations/donor-1/bag1.jpg';
    const overview = { language: 'hi' as const, summary: 'किनारे पर घिसाव दिख रहा है।' };
    const created = await request(harness.app).post('/api/v1/donations')
      .set('Authorization', `Bearer ${donor}`).send({
        items: [{ itemType: 'BLANKET', quantity: 1, condition: 'GOOD' }],
        fulfilmentMethod: 'DROP_OFF', photos: [{ objectKey: key }], photoOverviewLanguage: 'hi',
      }).expect(201);
    const id = created.body.data.donationId;
    expect(created.body.data.photoOverview).toBeUndefined();
    await request(harness.app).patch(`/api/v1/donations/${id}/status`)
      .set('Authorization', `Bearer ${centre}`).send({ status: 'DROPPED_OFF', centerId: 'C101' }).expect(200);

    const getOverview = (token: string) => request(harness.app).get(`/api/v1/donations/${id}/photo-overview`)
      .set('Authorization', `Bearer ${token}`);
    expect((await getOverview(centre).expect(200)).body.data).toBeNull();

    const db = harness.db as unknown as DynamoRepository;
    const generate = vi.fn().mockRejectedValueOnce(new Error('Temporary model failure')).mockResolvedValue(overview);
    const processor = new DonationPhotoOverviewProcessor(new DonationsRepository(db), new EventIdempotencyStore(db), generate);
    const event = {
      eventId: 'donation-overview-test', donationId: id, event: 'donation.changed' as const,
      operation: 'INSERT' as const, version: DOMAIN_EVENT_VERSION, entityType: 'DONATION',
      timestamp: new Date().toISOString(), targetRooms: [], notifyUserIds: [],
    };
    await processor.process({ ...event, operation: 'MODIFY' });
    expect(generate).not.toHaveBeenCalled();
    await expect(processor.process(event)).rejects.toThrow('Temporary model failure');
    await processor.process(event);
    await processor.process(event);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenLastCalledWith('donor-1', [key], 'hi', expect.anything());

    expect((await getOverview(centre).expect(200)).body.data).toEqual(overview);
    await getOverview(otherCentre).expect(403);
    await getOverview(donor).expect(403);
    const retrieved = await request(harness.app).get(`/api/v1/donations/${id}`)
      .set('Authorization', `Bearer ${donor}`).expect(200);
    expect(retrieved.body.data.photoOverview).toBeUndefined();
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
        photos: [{ objectKey: 'donations/donor-1/bag1.jpg' }],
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
        photos: [{ objectKey: 'donations/donor-1/bag1.jpg' }],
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
    const operatorToken = await harness.signToken('CENTRE_OPERATOR', 'op-1', {
      'custom:centerId': 'C101',
    });

    const createRes = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'JACKET', quantity: 8, condition: 'NEW' }],
        fulfilmentMethod: 'DROP_OFF',
        photos: [{ objectKey: 'donations/donor-1/bag1.jpg' }],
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
    const operatorToken = await harness.signToken('CENTRE_OPERATOR', 'op-1', {
      'custom:centerId': 'C101',
    });

    // Partial acceptance
    const d1 = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 10, condition: 'FAIR' }],
        fulfilmentMethod: 'DROP_OFF',
        photos: [{ objectKey: 'donations/donor-1/bag1.jpg' }],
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
        photos: [{ objectKey: 'donations/donor-1/bag1.jpg' }],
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
    const operatorToken = await harness.signToken('CENTRE_OPERATOR', 'op-1', {
      'custom:centerId': 'C101',
    });

    const created = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 6, condition: 'GOOD' }],
        fulfilmentMethod: 'PICKUP',
        pickupLocation: { latitude: 25.59, longitude: 85.13 },
        photos: [{ objectKey: 'donations/donor-1/bag1.jpg' }],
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

  it('rejects cross-donor S3 objectKey references and path traversal in donation photos', async () => {
    const donor1 = await harness.signToken('DONOR', 'donor-1');

    const crossDonor = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donor1}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 3, condition: 'GOOD' }],
        fulfilmentMethod: 'DROP_OFF',
        photos: [{ objectKey: 'donations/donor-2/other-photo.jpg' }],
      });
    expect(crossDonor.status).toBe(403);
    expect(crossDonor.body.error.code).toBe('FORBIDDEN');

    const traversal = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donor1}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 3, condition: 'GOOD' }],
        fulfilmentMethod: 'DROP_OFF',
        photos: [{ objectKey: 'donations/donor-1/../donor-2/other-photo.jpg' }],
      });
    expect(traversal.status).toBe(403);
    expect(traversal.body.error.code).toBe('FORBIDDEN');

    const listRes = await request(harness.app)
      .get('/api/v1/donations/my')
      .set('Authorization', `Bearer ${donor1}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(0);
  });

  it('rejects attaching non-existent S3 photo objects before persisting donation', async () => {
    const donor1 = await harness.signToken('DONOR', 'donor-1');
    harness.missingS3Keys.add('donations/donor-1/missing.jpg');

    const res = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donor1}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 2, condition: 'NEW' }],
        fulfilmentMethod: 'DROP_OFF',
        photos: [{ objectKey: 'donations/donor-1/missing.jpg' }],
      });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');

    const myRes = await request(harness.app)
      .get('/api/v1/donations/my')
      .set('Authorization', `Bearer ${donor1}`);
    expect(myRes.body.data).toHaveLength(0);
  });

  it('rolls back attached tags if a second photo fails or if DynamoDB persistence fails', async () => {
    const donor1 = await harness.signToken('DONOR', 'donor-1');
    const key1 = 'donations/donor-1/photo-1.jpg';
    const key2 = 'donations/donor-1/photo-2.jpg';

    // Simulate both uploaded as pending
    await harness.s3Client.send(
      new PutObjectCommand({
        Bucket: 'blanket-run-test-uploads',
        Key: key1,
        Tagging: 'upload-status=pending',
        IfNoneMatch: '*',
        Body: Buffer.from('img1'),
      }),
    );
    harness.missingS3Keys.add(key2);

    // Case 1: Failure on the second photo reverts key1 back to pending
    const secondFails = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donor1}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 2, condition: 'NEW' }],
        fulfilmentMethod: 'DROP_OFF',
        photos: [{ objectKey: key1 }, { objectKey: key2 }],
      });

    expect(secondFails.status).toBe(422);
    expect(harness.s3Tags.get(key1)).toBe('pending');
    expect((await request(harness.app).get('/api/v1/donations/my').set('Authorization', `Bearer ${donor1}`)).body.data).toHaveLength(0);

    // Case 2: Both S3 keys exist, but DynamoDB transactWrite fails -> both revert to pending
    harness.missingS3Keys.delete(key2);
    await harness.s3Client.send(
      new PutObjectCommand({
        Bucket: 'blanket-run-test-uploads',
        Key: key2,
        Tagging: 'upload-status=pending',
        IfNoneMatch: '*',
        Body: Buffer.from('img2'),
      }),
    );

    const dbSpy = vi
      .spyOn(harness.db, 'transactWrite')
      .mockRejectedValueOnce(new Error('Simulated DynamoDB write failure'));

    try {
      const dbFailRes = await request(harness.app)
        .post('/api/v1/donations')
        .set('Authorization', `Bearer ${donor1}`)
        .send({
          items: [{ itemType: 'BLANKET', quantity: 2, condition: 'NEW' }],
          fulfilmentMethod: 'DROP_OFF',
          photos: [{ objectKey: key1 }, { objectKey: key2 }],
        });
      expect(dbFailRes.status).toBe(500);
      expect(harness.s3Tags.get(key1)).toBe('pending');
      expect(harness.s3Tags.get(key2)).toBe('pending');
    } finally {
      dbSpy.mockRestore();
    }
  });

  it('transitions tag from pending to attached and rejects re-upload overwrite attempts with If-None-Match', async () => {
    const donor1 = await harness.signToken('DONOR', 'donor-1');

    const urlRes = await request(harness.app)
      .post('/api/v1/donations/upload-url')
      .set('Authorization', `Bearer ${donor1}`)
      .send({ contentType: 'image/jpeg', fileSizeBytes: 512 });

    expect(urlRes.status).toBe(201);
    const { objectKey, requiredHeaders } = urlRes.body.data as {
      objectKey: string;
      requiredHeaders: Record<string, string>;
    };
    expect(requiredHeaders['if-none-match']).toBe('*');
    expect(requiredHeaders['x-amz-tagging']).toBe('upload-status=pending');

    // Initial upload succeeds as pending
    await harness.s3Client.send(
      new PutObjectCommand({
        Bucket: 'blanket-run-test-uploads',
        Key: objectKey,
        ContentType: 'image/jpeg',
        ContentLength: 512,
        Tagging: requiredHeaders['x-amz-tagging'],
        IfNoneMatch: requiredHeaders['if-none-match'],
        Body: Buffer.alloc(512, 1),
      }),
    );
    expect(harness.s3Tags.get(objectKey)).toBe('pending');

    // Attach to donation -> transitions to attached
    const createRes = await request(harness.app)
      .post('/api/v1/donations')
      .set('Authorization', `Bearer ${donor1}`)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 4, condition: 'GOOD' }],
        fulfilmentMethod: 'DROP_OFF',
        photos: [{ objectKey }],
      });
    expect(createRes.status).toBe(201);
    expect(harness.s3Tags.get(objectKey)).toBe('attached');

    // Re-PUT attempt using still-valid presigned parameters fails with PreconditionFailed and preserves attached tag
    await expect(
      harness.s3Client.send(
        new PutObjectCommand({
          Bucket: 'blanket-run-test-uploads',
          Key: objectKey,
          ContentType: 'image/jpeg',
          ContentLength: 512,
          Tagging: requiredHeaders['x-amz-tagging'],
          IfNoneMatch: requiredHeaders['if-none-match'],
          Body: Buffer.alloc(512, 2),
        }),
      ),
    ).rejects.toMatchObject({ name: 'PreconditionFailed' });
    expect(harness.s3Tags.get(objectKey)).toBe('attached');
  });
});
