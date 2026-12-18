import request from 'supertest';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { encodeGeohash } from '../../src/utils/geo';
import { createTestHarness, type TestHarness } from '../helpers/testApp';

let harness: TestHarness;
let admin: string;
let donor: string;

beforeAll(async () => {
  harness = await createTestHarness();
  admin = await harness.signToken('ADMIN');
  donor = await harness.signToken('DONOR');
});
beforeEach(() => harness.db.clear());

const centreUrl = '/api/v1/centres/nearby?lat=0&lng=-0.001&radiusKm=1';
const volunteerUrl = '/api/v1/volunteers/nearby?lat=0&lng=-0.001&radiusKm=1';

function seedCentre(id: string, longitude: number, available: number) {
  const geohash = encodeGeohash(0, longitude, 5);
  harness.db.seedItem({
    PK: `CENTER#${id}`, SK: 'PROFILE', GSI2PK: `GEO#${geohash}`,
    GSI2SK: `CENTER#${id}`, centerId: id, name: id, status: 'ACTIVE',
    latitude: 0, longitude, geohash,
  });
  harness.db.seedItem({
    PK: `CENTER#${id}`, SK: 'STOCK#BLANKET', itemType: 'BLANKET',
    available, totalReceived: available,
  });
}

it('crosses a cell boundary, exhausts pages, deduplicates, and limits after stock and distance filters', async () => {
  seedCentre('near', -0.001, 1);
  seedCentre('A', 0.001, 5);
  seedCentre('B', 0.001, 5);
  seedCentre('outside', 0.02, 10);
  const query = harness.db.queryItems.bind(harness.db);
  const spy = vi.spyOn(harness.db, 'queryItems').mockImplementation(async (input) => {
    const page = await query(input.IndexName ? { ...input, Limit: 1 } : input);
    return input.IndexName ? { ...page, items: [...page.items, ...page.items] } : page;
  });
  try {
    const response = await request(harness.app)
      .get(`${centreUrl}&itemType=BLANKET&minAvailable=5&limit=2`).auth(admin, { type: 'bearer' });
    expect(response.status).toBe(200);
    expect(response.body.data.centres.map((centre: { centerId: string }) => centre.centerId)).toEqual(['A', 'B']);
    expect(response.body.data.centres[0].inventory.BLANKET.available).toBe(5);
    expect(spy.mock.calls.some(([input]) => Boolean(input.ExclusiveStartKey))).toBe(true);
  } finally {
    spy.mockRestore();
  }
});

it('filters volunteer capacity and availability using the corresponding indexes', async () => {
  const geohash = encodeGeohash(0, 0.001, 5);
  for (const [id, availability, carryingCapacity] of [
    ['ready', 'AVAILABLE', 20], ['small', 'AVAILABLE', 1], ['offline', 'OFFLINE', 30],
  ] as const) {
    harness.db.seedItem({
      PK: `VOLUNTEER#${id}`, SK: 'PROFILE', GSI2PK: `GEO#${geohash}`, GSI2SK: `VOLUNTEER#${id}`,
      ...(availability === 'AVAILABLE' ? { GSI3PK: 'VOLUNTEER#AVAILABLE', GSI3SK: `${geohash}#${id}` } : {}),
      volunteerId: id, name: id, latitude: 0, longitude: 0.001, geohash, availability, carryingCapacity,
    });
  }
  const available = await request(harness.app).get(`${volunteerUrl}&minCapacity=10`).auth(admin, { type: 'bearer' });
  expect(available.status).toBe(200);
  expect(available.body.data.volunteers.map((item: { volunteerId: string }) => item.volunteerId)).toEqual(['ready']);
  const all = await request(harness.app).get(`${volunteerUrl}&minCapacity=10&onlyAvailable=false`).auth(admin, { type: 'bearer' });
  expect(all.status).toBe(200);
  expect(all.body.data.volunteers.map((item: { volunteerId: string }) => item.volunteerId)).toEqual(['offline', 'ready']);
});

it('enforces authentication, role restrictions, and query bounds', async () => {
  expect((await request(harness.app).get(centreUrl)).status).toBe(401);
  for (const url of [centreUrl, volunteerUrl]) {
    expect((await request(harness.app).get(url).auth(donor, { type: 'bearer' })).status).toBe(403);
  }
  for (const url of [
    '/api/v1/centres/nearby?lat=&lng=0',
    '/api/v1/centres/nearby?lat=90&lng=0&radiusKm=200',
    `${volunteerUrl}&onlyAvailable=yes`,
  ]) {
    expect((await request(harness.app).get(url).auth(admin, { type: 'bearer' })).status).toBe(422);
  }
});
