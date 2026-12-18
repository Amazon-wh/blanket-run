import { describe, expect, it } from 'vitest';
import { canTransitionDonation, canVerifyDonation } from '../../src/modules/donations/donations.service';
import { encodeGeohash, filterAndSortByRadius, getGeohashCellsForRadius, haversineDistanceKm } from '../../src/utils/geo';

describe('nearby geospatial boundaries', () => {
  it('includes adjacent cells and wraps across the antimeridian', () => {
    for (const [west, east] of [[-0.001, 0.001], [179.999, -179.999]]) {
      expect(encodeGeohash(0, west, 5)).not.toBe(encodeGeohash(0, east, 5));
      expect(getGeohashCellsForRadius(0, west, 1, 5)).toContain(encodeGeohash(0, east, 5));
    }
  });

  it('includes exact-radius points and excludes more distant ones', () => {
    const origin = { latitude: 0, longitude: 0 };
    const boundary = { latitude: 0, longitude: 0.01 };
    const radius = haversineDistanceKm(origin, boundary);
    expect(filterAndSortByRadius(origin, [boundary, { ...boundary, longitude: 0.02 }], radius))
      .toEqual([{ ...boundary, distanceKm: radius }]);
  });

  it('rejects oversized searches before generating the cover', () => {
    expect(() => getGeohashCellsForRadius(89, 0, 200, 5, 1024)).toThrow(RangeError);
  });
});

describe('donation state validators', () => {
  it('allows lifecycle steps and blocks jumps and terminal transitions', () => {
    expect(canTransitionDonation('CREATED', 'PICKUP_SCHEDULED')).toBe(true);
    expect(canTransitionDonation('PICKUP_SCHEDULED', 'COLLECTED')).toBe(true);
    expect(canTransitionDonation('CREATED', 'ADDED_TO_INVENTORY')).toBe(false);
    expect(canTransitionDonation('REJECTED', 'CREATED')).toBe(false);
    expect(canTransitionDonation('ADDED_TO_INVENTORY', 'REJECTED')).toBe(false);
  });

  it('preserves the existing verification eligibility rules', () => {
    for (const status of ['CREATED', 'PICKUP_SCHEDULED', 'COLLECTED', 'DROPPED_OFF'] as const) {
      expect(canVerifyDonation(status)).toBe(true);
    }
    for (const status of ['VERIFIED', 'REJECTED', 'ADDED_TO_INVENTORY'] as const) {
      expect(canVerifyDonation(status)).toBe(false);
    }
  });
});
