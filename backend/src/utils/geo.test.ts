import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseGeohashPrecision,
  decodeGeohash,
  encodeGeohash,
  filterAndSortByRadius,
  getGeohashCellsForRadius,
  getGeohashNeighbor,
  getGeohashNeighbors,
  haversineDistanceKm,
} from './geo.js';

test('encodeGeohash matches expected precision-4 prefix for Patna coordinates', () => {
  const hash = encodeGeohash(25.5941, 85.1376, 4);
  assert.equal(hash, 'tus9');
});

test('encodeGeohash and decodeGeohash round-trip within decoded bounds', () => {
  const lat = 28.6139;
  const lon = 77.209;
  const hash = encodeGeohash(lat, lon, 6);
  const decoded = decodeGeohash(hash);

  assert.equal(hash.length, 6);
  assert.ok(lat >= decoded.bounds.minLat && lat <= decoded.bounds.maxLat);
  assert.ok(lon >= decoded.bounds.minLon && lon <= decoded.bounds.maxLon);
});

test('getGeohashNeighbors returns 8 distinct adjacent cells', () => {
  const neighbors = getGeohashNeighbors('tdr1');
  assert.equal(neighbors.length, 8);
  assert.equal(new Set(neighbors).size, 8);
  assert.ok(!neighbors.includes('tdr1'));
});

test('getGeohashNeighbor returns null beyond poles and wraps across antimeridian', () => {
  const northPoleCell = encodeGeohash(89.99, 10, 4);
  assert.equal(getGeohashNeighbor(northPoleCell, 1, 0), null);

  const eastEdgeCell = encodeGeohash(0, 179.99, 4);
  const wrappedEast = getGeohashNeighbor(eastEdgeCell, 0, 1);
  assert.ok(wrappedEast !== null);
  const decoded = decodeGeohash(wrappedEast);
  assert.ok(decoded.longitude < 0);
});

test('getGeohashCellsForRadius includes cross-boundary cell when point is near edge', () => {
  const centerHash = 'tdr1';
  const { bounds } = decodeGeohash(centerHash);

  // Place origin 0.5 km south of the northern cell boundary of tdr1
  const originLat = bounds.maxLat - 0.0045;
  const originLon = (bounds.minLon + bounds.maxLon) / 2;
  const northNeighbor = getGeohashNeighbor(centerHash, 1, 0);
  assert.ok(northNeighbor);

  // Point 1 km north of origin sits inside the northern neighbor cell
  const targetLat = originLat + 0.009;
  assert.equal(encodeGeohash(targetLat, originLon, 4), northNeighbor);

  const cells = getGeohashCellsForRadius(originLat, originLon, 3, 4);
  assert.ok(cells.includes(centerHash));
  assert.ok(
    cells.includes(northNeighbor),
    `Expected ${northNeighbor} to be included in ${cells.join(', ')}`,
  );
});

test('haversineDistanceKm returns 0 for identical points and accurate distance between cities', () => {
  const patna = { latitude: 25.5941, longitude: 85.1376 };
  assert.equal(haversineDistanceKm(patna, patna), 0);

  // Patna to Gaya is roughly 90-100 km
  const gaya = { latitude: 24.7914, longitude: 85.0002 };
  const dist = haversineDistanceKm(patna, gaya);
  assert.ok(dist > 85 && dist < 98, `Unexpected distance ${dist}`);
});

test('filterAndSortByRadius excludes out-of-radius points and sorts ascending', () => {
  const origin = { latitude: 25.5941, longitude: 85.1376 };
  const results = filterAndSortByRadius(
    origin,
    [
      { id: 'far', latitude: 24.7914, longitude: 85.0002 },
      { id: 'mid', latitude: 25.63, longitude: 85.14 },
      { id: 'near', latitude: 25.6039, longitude: 85.1372 },
    ],
    10,
  );

  assert.deepEqual(
    results.map((r) => r.id),
    ['near', 'mid'],
  );
  assert.ok(results[0].distanceKm < results[1].distanceKm);
});

test('chooseGeohashPrecision and input validation behave as expected', () => {
  assert.equal(chooseGeohashPrecision(1), 6);
  assert.equal(chooseGeohashPrecision(5), 5);
  assert.equal(chooseGeohashPrecision(20), 4);
  assert.equal(chooseGeohashPrecision(100), 3);

  assert.throws(() => encodeGeohash(95, 0, 4), RangeError);
  assert.throws(() => encodeGeohash(0, 185, 4), RangeError);
  assert.throws(() => decodeGeohash('invalid!'), Error);
});
