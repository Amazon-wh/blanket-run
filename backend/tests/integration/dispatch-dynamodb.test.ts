import { randomUUID } from 'node:crypto';
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DynamoRepository, KeyBuilder } from '../../src/config/dynamodb';
import { DispatchRepository } from '../../src/modules/dispatch/dispatch.repository';
import { DispatchService } from '../../src/modules/dispatch/dispatch.service';
import type { ClaimInput, Reservation } from '../../src/modules/dispatch/dispatch.types';
import type { AuthenticatedUser } from '../../src/types/common.types';
import { encodeGeohash } from '../../src/utils/geohash';
import { createTestHarness } from '../helpers/testApp';

const enabled = process.env.TEST_DISPATCH_DYNAMODB_LOCAL === '1';
const client = new DynamoDBClient({
  endpoint: 'http://localhost:8000', region: 'ap-south-1',
  credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
});
const tableName = `blanket-run-dispatch-test-${randomUUID()}`;
const db = new DynamoRepository(DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
}), tableName);

describe.runIf(enabled)('Phase 2 transactions on DynamoDB Local', () => {
  let api: Awaited<ReturnType<typeof createTestHarness>>;
  const now = new Date().toISOString();
  const geo = { latitude: 25.5941, longitude: 85.1376 };
  const geohash = encodeGeohash(geo.latitude, geo.longitude, 5);
  const urls = '/api/v1';
  const auth = async (role: AuthenticatedUser['role'], userId: string, claims?: Record<string, unknown>) =>
    `Bearer ${await api.signToken(role, userId, claims)}`;
  const volunteer = (userId: string): AuthenticatedUser => ({ userId, role: 'VOLUNTEER', groups: [], tokenUse: 'id' });
  const dispatch = new DispatchService(new DispatchRepository(db));
  const stock = (centerId: string) => db.getItem(KeyBuilder.centreStock(centerId, 'BLANKET'), { ConsistentRead: true });
  const run = () => request(api.app);
  let created = false;

  beforeAll(async () => {
    const indexes = ['GSI1', 'GSI2', 'GSI3'];
    const schema = (prefix: string) => [
      { AttributeName: `${prefix}PK`, KeyType: 'HASH' as const },
      { AttributeName: `${prefix}SK`, KeyType: 'RANGE' as const },
    ];
    await client.send(new CreateTableCommand({
      TableName: tableName, BillingMode: 'PAY_PER_REQUEST',
      KeySchema: schema(''),
      AttributeDefinitions: ['', ...indexes].flatMap((prefix) => schema(prefix)
        .map(({ AttributeName }) => ({ AttributeName, AttributeType: 'S' as const }))),
      GlobalSecondaryIndexes: indexes.map((IndexName) => ({
        IndexName, KeySchema: schema(IndexName), Projection: { ProjectionType: 'ALL' },
      })),
    }));
    created = true;
    api = await createTestHarness({ dynamoRepository: db });
  }, 15000);

  afterAll(async () => {
    if (created) await client.send(new DeleteTableCommand({ TableName: tableName }));
    client.destroy();
  });

  async function fixture(quantity: number, shelterGeo = geo) {
    const prefix = randomUUID();
    const centerId = `C-${prefix}`;
    const a = `va-${prefix}`;
    const b = `vb-${prefix}`;
    const operator = await auth('SHELTER_OPERATOR', `s-${prefix}`);
    const centreOperator = await auth('CENTRE_OPERATOR', `c-${prefix}`, { 'custom:centerId': centerId });
    const shelter = await run().post(`${urls}/shelters`).set('Authorization', operator)
      .send({ ...shelterGeo, name: 'Test shelter', location: 'Patna' }).expect(201);
    const shelterId: string = shelter.body.data.shelterId;
    const demand = await run().post(`${urls}/shelters/${shelterId}/requests`).set('Authorization', operator)
      .send({ items: [{ itemType: 'BLANKET', quantity }], urgency: 'CRITICAL' }).expect(201);
    const requestId: string = demand.body.data.requestId;
    await db.putItem({
      ...KeyBuilder.centre(centerId), centerId, name: 'Test centre', location: 'Patna', geohash,
      ...geo, status: 'ACTIVE', GSI2PK: `GEO#${geohash}`, GSI2SK: `CENTER#${centerId}`, updatedAt: now,
    });
    await Promise.all([a, b].map((volunteerId) => db.putItem({
      ...KeyBuilder.volunteer(volunteerId), volunteerId, name: 'Test volunteer', location: 'Patna', geohash, ...geo,
      availability: 'AVAILABLE', carryingCapacity: quantity, vehicleType: 'CAR', updatedAt: now,
      GSI3PK: 'VOLUNTEER#AVAILABLE', GSI3SK: `${geohash}#${volunteerId}`,
    })));
    return { input: { centerId, requestId, itemType: 'BLANKET', quantity } satisfies ClaimInput,
      a, b, operator, centreOperator, shelterId };
  }

  async function seedStock(input: ClaimInput, quantity = input.quantity) {
    await db.putItem({
      ...KeyBuilder.centreStock(input.centerId, input.itemType), centerId: input.centerId, itemType: input.itemType,
      available: quantity, totalReceived: quantity, reserved: 0, pickedUp: 0, delivered: 0, updatedAt: now,
    });
  }

  it('verifies a donation, ranks and claims its QR bundle, and confirms split receipts exactly once', async () => {
    const { input, a, b, operator, centreOperator, shelterId } = await fixture(6);
    const donor = await auth('DONOR', 'test-donor');
    const admin = await auth('ADMIN', 'test-admin');
    const aToken = await auth('VOLUNTEER', a);
    const bToken = await auth('VOLUNTEER', b);
    const donation = await run().post(`${urls}/donations`).set('Authorization', donor)
      .send({
        items: [{ itemType: 'BLANKET', quantity: 6, condition: 'GOOD' }], fulfilmentMethod: 'DROP_OFF',
        photos: [{ objectKey: 'donations/test-donor/blankets.jpg' }],
      }).expect(201);
    await run().post(`${urls}/donations/${donation.body.data.donationId}/verify`).set('Authorization', centreOperator)
      .send({ centerId: input.centerId, acceptedItems: [{ itemType: 'BLANKET', quantity: 6, condition: 'GOOD' }] }).expect(200);
    const bundle = await run().post(`${urls}/bundles`).set('Authorization', centreOperator)
      .send({ centerId: input.centerId, itemType: 'BLANKET', quantity: 6, donationId: donation.body.data.donationId }).expect(201);
    const { bundleId, qrTokenId } = bundle.body.data;
    const matches = await run().post(`${urls}/matching/recommend`).set('Authorization', admin).send({ requestId: input.requestId }).expect(200);
    expect(matches.body.data.recommendations[0]).toMatchObject({
      rank: 1, scoreBreakdown: { urgency: 1 }, routeEstimate: { source: 'HAVERSINE' },
      allocations: [{ centerId: input.centerId, bundleId, allocatedQuantity: 6 }],
    });
    const offers = await run().get(`${urls}/volunteers/offers`).set('Authorization', aToken).expect(200);
    expect(offers.body.data).toEqual(expect.arrayContaining([expect.objectContaining({ bundleId, pickupStop: { name: 'Test centre', location: geo }, dropoffStop: { name: 'Test shelter', location: geo } })]));
    expect(JSON.stringify(offers.body)).not.toContain(qrTokenId);
    const reserve = (token: string, key: string, body = { ...input, bundleId }) =>
      run().post(`${urls}/reservations`).set('Authorization', token).set('Idempotency-Key', key).send(body);
    const sameKey = await Promise.all([reserve(aToken, 'claim'), reserve(aToken, 'claim')]);
    expect(sameKey.map(({ status }) => status)).toEqual([201, 201]);
    expect(sameKey[1].body).toEqual(sameKey[0].body);
    await reserve(aToken, 'claim', { ...input, bundleId, quantity: 5 }).expect(409);
    const rejected = await reserve(bToken, 'other').expect(409);
    expect(rejected.body.error.code).toBe('INSUFFICIENT_INVENTORY');
    const claim: Reservation = sameKey[0].body.data;
    const deliveryPath = `${urls}/deliveries/${claim.deliveryId}`;
    await run().get(deliveryPath).set('Authorization', bToken).expect(403);
    const route = await run().get(deliveryPath).set('Authorization', aToken).expect(200);
    expect(route.body.data).toMatchObject({ pickupStop: { location: geo }, dropoffStop: { location: geo } });
    await run().post(`${urls}/reservations/${claim.reservationId}/confirm`).set('Authorization', aToken).expect(200);
    await run().post(`${deliveryPath}/pickup`).set('Authorization', bToken).send({ qrTokenId }).expect(403);
    await run().post(`${deliveryPath}/pickup`).set('Authorization', aToken).send({ qrTokenId: 'wrong-token' }).expect(409);
    const scans = await Promise.all([1, 2].map(() => run().post(`${deliveryPath}/pickup`).set('Authorization', aToken).send({ qrTokenId })));
    expect(scans.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(scans.find(({ status }) => status === 409)?.body.error.code).toBe('ALREADY_SCANNED');
    await run().post(`${urls}/reservations/${claim.reservationId}/cancel`).set('Authorization', aToken).expect(409);
    expect(await stock(input.centerId)).toMatchObject({ available: 0, reserved: 0, pickedUp: 6 });
    const receipt = (token: string, key: string, deliveredQuantity: number, receiptId?: string, notes?: string) =>
      run().post(`${deliveryPath}/complete`).set('Authorization', token).set('Idempotency-Key', key)
        .send({ deliveredQuantity, receiptId, notes });
    const proposed = await receipt(aToken, 'report-one', 6).expect(200);
    expect(await stock(input.centerId)).toMatchObject({ reserved: 0, pickedUp: 6, delivered: 0 });
    const pending = await run().get(`${urls}/shelters/receipts`).set('Authorization', operator).expect(200);
    expect(pending.body.data[0].deliveryId).toBe(claim.deliveryId);
    const first = proposed.body.data.pendingReceipt.receiptId;
    await receipt(await auth('SHELTER_OPERATOR', 'other-operator'), 'wrong-user', 6, first).expect(403);
    await receipt(operator, 'zero', 0, first).expect(422);
    const zero = await receipt(operator, 'zero', 0, first, 'Bundle had not arrived').expect(200);
    expect(zero.body.data).toMatchObject({ status: 'IN_TRANSIT', remainingQuantity: 6 });
    const retried = await receipt(aToken, 'report-two', 6).expect(200);
    const second = retried.body.data.pendingReceipt.receiptId;
    const [partial, partialReplay] = await Promise.all([1, 2].map(() =>
      receipt(operator, 'partial', 4, second, 'Two units remain with volunteer').expect(200)));
    expect(partial.body.data).toMatchObject({ status: 'IN_TRANSIT', deliveredQuantity: 4, remainingQuantity: 2 });
    expect(partialReplay.body).toEqual(partial.body);
    expect(await stock(input.centerId)).toMatchObject({ totalReceived: 6, available: 0, reserved: 0, pickedUp: 2, delivered: 4 });
    const remaining = await receipt(aToken, 'report-three', 2).expect(200);
    const third = remaining.body.data.pendingReceipt.receiptId;
    await receipt(operator, 'finish', 2, third).expect(200);
    expect(await stock(input.centerId)).toMatchObject({ totalReceived: 6, available: 0, reserved: 0, pickedUp: 0, delivered: 6 });
    expect(await dispatch.reservation(claim.reservationId)).toMatchObject({ status: 'COMPLETED' });
    const list = await run().get(`${urls}/shelters/${shelterId}/requests`).set('Authorization', operator).expect(200);
    expect(list.body.data[0]).toMatchObject({ status: 'FULFILLED', items: [{ allocatedQuantity: 0, fulfilledQuantity: 6, outstandingQuantity: 0 }] });
  }, 20000);

  it('allows one last-stock claim and releases a cancelled reservation only once', async () => {
    const { input, a, b } = await fixture(5);
    await seedStock(input);
    const tokens = await Promise.all([auth('VOLUNTEER', a), auth('VOLUNTEER', b)]);
    const attempts = await Promise.all(tokens.map((token, index) =>
      run().post(`${urls}/reservations`).set('Authorization', token).set('Idempotency-Key', `claim-${index}`).send(input)));
    expect(attempts.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(attempts.find(({ status }) => status === 409)?.body.error.code).toBe('INSUFFICIENT_INVENTORY');
    const claim: Reservation = attempts.find(({ status }) => status === 201)?.body.data;
    const bundle = await db.getItem(KeyBuilder.bundle(claim.bundleId));
    expect(bundle).toMatchObject({ status: 'RESERVED', quantity: 5, qrTokenId: expect.stringMatching(/^brq_[A-Za-z0-9_-]{32}$/) });
    await Promise.all([1, 2].map(() => dispatch.release(claim.reservationId, volunteer(claim.volunteerId))));
    expect(await stock(input.centerId)).toMatchObject({ totalReceived: 5, available: 5, bundledQuantity: 5, reserved: 0, pickedUp: 0 });
    expect(await dispatch.request(input.requestId)).toMatchObject({ status: 'OPEN', items: [{ allocatedQuantity: 0, outstandingQuantity: 5 }] });
    const rescued = await dispatch.claim(volunteer(a), { ...input, bundleId: claim.bundleId }, 'claim-packed');
    expect(rescued.bundleId).toBe(claim.bundleId);
    expect(await stock(input.centerId)).toMatchObject({ available: 0, bundledQuantity: 0, reserved: 5 });
    await dispatch.confirm(volunteer(a), rescued.reservationId);
    const [cancelled, pickedUp] = await Promise.all([
      run().post(`${urls}/reservations/${rescued.reservationId}/cancel`).set('Authorization', tokens[0]),
      run().post(`${urls}/deliveries/${rescued.deliveryId}/pickup`).set('Authorization', tokens[0])
        .send({ qrTokenId: bundle?.qrTokenId }),
    ]);
    expect([cancelled.status, pickedUp.status].sort()).toEqual([200, 409]);
    const cancelledFirst = cancelled.status === 200;
    expect(await dispatch.delivery(rescued.deliveryId)).toMatchObject({
      status: cancelledFirst ? 'CANCELLED' : 'IN_TRANSIT',
    });
    expect(await stock(input.centerId)).toMatchObject({
      available: cancelledFirst ? 5 : 0, reserved: 0, pickedUp: cancelledFirst ? 0 : 5,
    });
  }, 15000);

  it('serializes a pickup racing a scheduled release and ignores repeated expiry runs', async () => {
    const { input, a, b } = await fixture(4);
    await seedStock(input, 10);
    await expect(dispatch.claim(volunteer(a), { ...input, quantity: 5 }, 'demand-limit'))
      .rejects.toMatchObject({ code: 'STATE_CONFLICT', message: expect.stringContaining('shelter request') });
    await db.updateItem(KeyBuilder.volunteer(a), {
      UpdateExpression: 'SET carryingCapacity = :capacity',
      ExpressionAttributeValues: { ':capacity': 2 },
    });
    await expect(dispatch.claim(volunteer(a), input, 'capacity-limit'))
      .rejects.toMatchObject({ code: 'STATE_CONFLICT', message: expect.stringContaining('capacity') });
    expect(await stock(input.centerId)).toMatchObject({ available: 10, reserved: 0 });
    await seedStock(input);
    const claim = await dispatch.claim(volunteer(b), input, 'claim-due');
    await dispatch.confirm(volunteer(b), claim.reservationId);
    const due = new Date(claim.expiresAt);
    const beforeDue = new Date(due.getTime() - 1);
    const repo = new DispatchRepository(db);
    const scheduler = new DispatchService(repo, () => due);
    const scanner = new DispatchService(repo, () => beforeDue);
    const bundle = await repo.get<{ qrTokenId: string }>(KeyBuilder.bundle(claim.bundleId));
    await Promise.allSettled([scanner.pickup(volunteer(b), claim.deliveryId, bundle!.qrTokenId), scheduler.expireDue()]);
    await Promise.all([scheduler.expireDue(), scheduler.expireDue()]);
    const current = await dispatch.reservation(claim.reservationId);
    expect(['PICKED_UP', 'EXPIRED']).toContain(current.status);
    const pickedUp = current.status === 'PICKED_UP';
    expect(await stock(input.centerId)).toMatchObject({ totalReceived: 4, available: pickedUp ? 0 : 4, reserved: 0, pickedUp: pickedUp ? 4 : 0 });
    expect((await dispatch.request(input.requestId)).items[0].allocatedQuantity).toBe(pickedUp ? 4 : 0);

    const expiredFixture = await fixture(3);
    await seedStock(expiredFixture.input);
    const expired = await dispatch.claim(volunteer(expiredFixture.a), expiredFixture.input, 'expire');
    const repeatWorker = new DispatchService(repo, () => new Date(expired.expiresAt));
    await repeatWorker.expireDue();
    await repeatWorker.expireDue();
    expect((await dispatch.reservation(expired.reservationId)).status).toBe('EXPIRED');
    expect(await stock(expired.centerId)).toMatchObject({ available: 3, bundledQuantity: 3, reserved: 0 });
  }, 15000);

  it('releases unpicked goods on reduction and redirects the remaining custody only after a pending receipt settles', async () => {
    const source = await fixture(8);
    const newLocation = { ...geo, longitude: geo.longitude + 0.01 };
    const destination = await fixture(4, newLocation);
    await seedStock(source.input);
    const admin = await auth('ADMIN', 'dispatcher');
    const aToken = await auth('VOLUNTEER', source.a);
    const loaded = await dispatch.claim(volunteer(source.a), { ...source.input, quantity: 4 }, 'loaded');
    const waiting = await dispatch.claim(volunteer(source.b), { ...source.input, quantity: 4 }, 'waiting');
    await dispatch.confirm(volunteer(source.a), loaded.reservationId);
    const bundle = await db.getItem(KeyBuilder.bundle(loaded.bundleId));
    await dispatch.pickup(volunteer(source.a), loaded.deliveryId, String(bundle?.qrTokenId));
    const reported = await run().post(`${urls}/deliveries/${loaded.deliveryId}/complete`)
      .set('Authorization', aToken).set('Idempotency-Key', 'drop-off').send({ deliveredQuantity: 1 }).expect(200);
    const receiptId = reported.body.data.pendingReceipt.receiptId;
    const reduction = await run().patch(`${urls}/requests/${source.input.requestId}`).set('Authorization', source.operator)
      .send({ items: [{ itemType: 'BLANKET', quantity: 1 }] }).expect(200);
    expect(reduction.body.data.items[0]).toMatchObject({ requestedQuantity: 1, allocatedQuantity: 4, outstandingQuantity: 0 });
    expect(await dispatch.reservation(waiting.reservationId)).toMatchObject({ status: 'CANCELLED' });
    expect(await dispatch.delivery(loaded.deliveryId)).toMatchObject({ reallocationRequired: true, volunteerId: source.a });
    expect(await stock(source.input.centerId)).toMatchObject({ totalReceived: 8, available: 4, reserved: 0, pickedUp: 4, delivered: 0 });

    const redirect = () => run().post(`${urls}/dispatch/reassign`).set('Authorization', admin).set('Idempotency-Key', 'redirect')
      .send({ deliveryId: loaded.deliveryId, requestId: destination.input.requestId, reason: 'Reduced shelter demand' });
    const receipt = () => run().post(`${urls}/deliveries/${loaded.deliveryId}/complete`).set('Authorization', source.operator)
      .set('Idempotency-Key', 'receive-one').send({ receiptId, deliveredQuantity: 1 });
    const [redirection, confirmed] = await Promise.all([redirect(), receipt()]);
    expect([200, 409]).toContain(redirection.status);
    expect(confirmed.status).toBe(200);
    const final = await redirect().expect(200);
    expect(final.body.data).toMatchObject({
      shelterId: destination.shelterId, remainingQuantity: 3, deliveredQuantity: 1, volunteerId: source.a, reallocationRequired: false,
    });
    const route = await run().get(`${urls}/deliveries/${loaded.deliveryId}`).set('Authorization', aToken).expect(200);
    expect(route.body.data).toMatchObject({ pickupStop: { location: geo }, dropoffStop: { location: newLocation } });
    expect((await dispatch.request(source.input.requestId)).items[0]).toMatchObject({ allocatedQuantity: 0, fulfilledQuantity: 1 });
    expect((await dispatch.request(destination.input.requestId)).items[0]).toMatchObject({ allocatedQuantity: 3, fulfilledQuantity: 0 });
    expect(await stock(source.input.centerId)).toMatchObject({ totalReceived: 8, available: 4, reserved: 0, pickedUp: 3, delivered: 1 });
    await run().get(`${urls}/admin/requests/${destination.input.requestId}/audit`).set('Authorization', admin)
      .expect(200).expect(({ body }) => expect(body.data[0]).toMatchObject({ action: 'REDIRECTED_IN', quantity: 3 }));
  }, 15000);

  it('rejects a volunteer assignment and rolls back a split when one leg loses stock', async () => {
    const source = await fixture(6);
    const secondCentre = await fixture(3);
    const a = { ...source.input, volunteerId: source.a, quantity: 3 };
    const b = { ...a, centerId: secondCentre.input.centerId, volunteerId: source.b };
    await seedStock(a);
    await seedStock(b);
    const admin = await auth('ADMIN', 'dispatcher');
    const aToken = await auth('VOLUNTEER', source.a);
    const assign = (token: string) => run().post(`${urls}/dispatch/assign`).set('Authorization', token)
      .set('Idempotency-Key', 'split').send({ assignments: [a, b] });
    await assign(aToken).expect(403);
    const transact = db.transactWrite.bind(db);
    const race = vi.spyOn(db, 'transactWrite').mockImplementationOnce(async (items) => {
      // A stock update lands after both assignment legs pass their initial reads.
      await seedStock(b, 0);
      return transact(items);
    });
    try {
      await assign(admin).expect(409);
    } finally {
      race.mockRestore();
    }
    expect(await stock(a.centerId)).toMatchObject({ available: 3, reserved: 0 });
    expect((await dispatch.request(a.requestId)).items[0].allocatedQuantity).toBe(0);
    await seedStock(b);
    const result = await assign(admin).expect(201);
    expect(result.body.data).toHaveLength(2);
    expect((await assign(admin).expect(201)).body).toEqual(result.body);
    expect((await dispatch.request(a.requestId)).items[0].allocatedQuantity).toBe(6);
  }, 15000);

});
