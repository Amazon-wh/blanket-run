export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface GeohashBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface DecodedGeohash {
  latitude: number;
  longitude: number;
  bounds: GeohashBounds;
}

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
const BASE32_LOOKUP = new Map<string, number>(
  [...BASE32].map((char, index) => [char, index]),
);

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Validates that a GeoPoint has finite latitude [-90, 90] and longitude [-180, 180].
 */
export function validateGeoPoint(point: GeoPoint): void {
  if (
    !Number.isFinite(point.latitude) ||
    point.latitude < -90 ||
    point.latitude > 90
  ) {
    throw new RangeError(
      `Invalid latitude ${point.latitude}; expected a finite number between -90 and 90.`,
    );
  }
  if (
    !Number.isFinite(point.longitude) ||
    point.longitude < -180 ||
    point.longitude > 180
  ) {
    throw new RangeError(
      `Invalid longitude ${point.longitude}; expected a finite number between -180 and 180.`,
    );
  }
}

function normalizeLongitude(lon: number): number {
  let wrapped = ((lon + 180) % 360 + 360) % 360 - 180;
  if (wrapped === -180 && lon > 0) {
    wrapped = 180;
  }
  return wrapped;
}

/**
 * Encodes latitude and longitude into a Base32 geohash string.
 */
export function encodeGeohash(
  latitude: number,
  longitude: number,
  precision = 4,
): string {
  validateGeoPoint({ latitude, longitude });
  if (!Number.isInteger(precision) || precision < 1 || precision > 12) {
    throw new RangeError(
      `Invalid geohash precision ${precision}; expected an integer from 1 to 12.`,
    );
  }

  let minLat = -90;
  let maxLat = 90;
  let minLon = -180;
  let maxLon = 180;

  let isEvenBit = true;
  let bit = 0;
  let ch = 0;
  let hash = '';

  while (hash.length < precision) {
    if (isEvenBit) {
      const midLon = (minLon + maxLon) / 2;
      if (longitude >= midLon) {
        ch = (ch << 1) | 1;
        minLon = midLon;
      } else {
        ch = ch << 1;
        maxLon = midLon;
      }
    } else {
      const midLat = (minLat + maxLat) / 2;
      if (latitude >= midLat) {
        ch = (ch << 1) | 1;
        minLat = midLat;
      } else {
        ch = ch << 1;
        maxLat = midLat;
      }
    }

    isEvenBit = !isEvenBit;
    bit += 1;

    if (bit === 5) {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }

  return hash;
}

/**
 * Decodes a Base32 geohash string into its center point and bounding box.
 */
export function decodeGeohash(geohash: string): DecodedGeohash {
  if (typeof geohash !== 'string' || geohash.length === 0) {
    throw new Error('Geohash must be a non-empty string.');
  }

  const normalized = geohash.toLowerCase();
  let minLat = -90;
  let maxLat = 90;
  let minLon = -180;
  let maxLon = 180;
  let isEvenBit = true;

  for (const char of normalized) {
    const value = BASE32_LOOKUP.get(char);
    if (value === undefined) {
      throw new Error(`Invalid geohash character "${char}" in "${geohash}".`);
    }

    for (let mask = 16; mask >= 1; mask >>= 1) {
      if (isEvenBit) {
        const midLon = (minLon + maxLon) / 2;
        if (value & mask) {
          minLon = midLon;
        } else {
          maxLon = midLon;
        }
      } else {
        const midLat = (minLat + maxLat) / 2;
        if (value & mask) {
          minLat = midLat;
        } else {
          maxLat = midLat;
        }
      }
      isEvenBit = !isEvenBit;
    }
  }

  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLon + maxLon) / 2,
    bounds: { minLat, maxLat, minLon, maxLon },
  };
}

/**
 * Computes an adjacent geohash cell at the same precision by stepping (dLat, dLon) cells.
 */
export function getGeohashNeighbor(
  geohash: string,
  dLat: -1 | 0 | 1,
  dLon: -1 | 0 | 1,
): string | null {
  const decoded = decodeGeohash(geohash);
  const latSpan = decoded.bounds.maxLat - decoded.bounds.minLat;
  const lonSpan = decoded.bounds.maxLon - decoded.bounds.minLon;

  const targetLat = decoded.latitude + dLat * latSpan;
  if (targetLat > 90 || targetLat < -90) {
    return null;
  }

  const targetLon = normalizeLongitude(decoded.longitude + dLon * lonSpan);
  return encodeGeohash(targetLat, targetLon, geohash.length);
}

/**
 * Returns the 8 surrounding geohash neighbor cells (deduplicated, excluding the input cell).
 */
export function getGeohashNeighbors(geohash: string): string[] {
  const normalized = geohash.toLowerCase();
  const neighbors = new Set<string>();

  for (const dLat of [-1, 0, 1] as const) {
    for (const dLon of [-1, 0, 1] as const) {
      if (dLat === 0 && dLon === 0) {
        continue;
      }
      const neighbor = getGeohashNeighbor(normalized, dLat, dLon);
      if (neighbor && neighbor !== normalized) {
        neighbors.add(neighbor);
      }
    }
  }

  return [...neighbors];
}

/**
 * Great-circle distance in kilometers between two geographic coordinates using Haversine.
 */
export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  validateGeoPoint(a);
  validateGeoPoint(b);

  const dLat = (b.latitude - a.latitude) * DEG_TO_RAD;
  const dLon = (b.longitude - a.longitude) * DEG_TO_RAD;
  const lat1 = a.latitude * DEG_TO_RAD;
  const lat2 = b.latitude * DEG_TO_RAD;

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);

  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));

  return EARTH_RADIUS_KM * c;
}

/**
 * Recommends a geohash precision that keeps radius cell expansion compact.
 */
export function chooseGeohashPrecision(radiusKm: number): number {
  if (!Number.isFinite(radiusKm) || radiusKm <= 0) {
    throw new RangeError(`Invalid radiusKm ${radiusKm}; must be > 0.`);
  }
  if (radiusKm <= 1.5) return 6;
  if (radiusKm <= 10) return 5;
  if (radiusKm <= 45) return 4;
  return 3;
}

function minDistanceToBoundsKm(origin: GeoPoint, bounds: GeohashBounds): number {
  const clampedLat = Math.min(
    Math.max(origin.latitude, bounds.minLat),
    bounds.maxLat,
  );
  const clampedLon = Math.min(
    Math.max(origin.longitude, bounds.minLon),
    bounds.maxLon,
  );
  return haversineDistanceKm(origin, {
    latitude: clampedLat,
    longitude: clampedLon,
  });
}

/**
 * Returns all geohash cells (at the configured GSI precision, default 4)
 * whose bounding boxes intersect the search circle (latitude, longitude, radiusKm).
 */
export function getGeohashCellsForRadius(
  latitude: number,
  longitude: number,
  radiusKm: number,
  precision = 4,
): string[] {
  const origin: GeoPoint = { latitude, longitude };
  validateGeoPoint(origin);
  if (!Number.isFinite(radiusKm) || radiusKm < 0) {
    throw new RangeError(`Invalid radiusKm ${radiusKm}; must be >= 0.`);
  }

  const centerHash = encodeGeohash(latitude, longitude, precision);
  if (radiusKm === 0) {
    return [centerHash];
  }

  const { bounds } = decodeGeohash(centerHash);
  const latCellSpan = bounds.maxLat - bounds.minLat;
  const lonCellSpan = bounds.maxLon - bounds.minLon;

  const latDeltaDeg = (radiusKm / EARTH_RADIUS_KM) * RAD_TO_DEG;
  const cosLat = Math.cos(latitude * DEG_TO_RAD);
  const lonDeltaDeg =
    cosLat > 1e-6 ? Math.min(180, latDeltaDeg / cosLat) : 180;

  const latSteps = Math.ceil(latDeltaDeg / latCellSpan) + 1;
  const lonSteps = Math.ceil(lonDeltaDeg / lonCellSpan) + 1;

  // Safety cap for extreme polar/global queries
  const maxSteps = 50;
  const clampedLatSteps = Math.min(latSteps, maxSteps);
  const clampedLonSteps = Math.min(lonSteps, maxSteps);

  const cells = new Set<string>([centerHash]);
  const centerDecoded = decodeGeohash(centerHash);

  for (let i = -clampedLatSteps; i <= clampedLatSteps; i += 1) {
    const sampleLat = centerDecoded.latitude + i * latCellSpan;
    if (sampleLat < -90 || sampleLat > 90) {
      continue;
    }

    for (let j = -clampedLonSteps; j <= clampedLonSteps; j += 1) {
      const sampleLon = normalizeLongitude(
        centerDecoded.longitude + j * lonCellSpan,
      );
      const cellHash = encodeGeohash(sampleLat, sampleLon, precision);
      if (cells.has(cellHash)) {
        continue;
      }

      const cellDecoded = decodeGeohash(cellHash);
      if (minDistanceToBoundsKm(origin, cellDecoded.bounds) <= radiusKm + 1e-6) {
        cells.add(cellHash);
      }
    }
  }

  return [...cells];
}

/**
 * Filters candidates to those within radiusKm of origin and sorts ascending by Haversine distance.
 */
export function filterAndSortByRadius<T extends GeoPoint>(
  origin: GeoPoint,
  candidates: readonly T[],
  radiusKm: number,
): Array<T & { distanceKm: number }> {
  validateGeoPoint(origin);
  if (!Number.isFinite(radiusKm) || radiusKm < 0) {
    throw new RangeError(`Invalid radiusKm ${radiusKm}; must be >= 0.`);
  }

  return candidates
    .map((candidate) => ({
      ...candidate,
      distanceKm: haversineDistanceKm(origin, candidate),
    }))
    .filter((candidate) => candidate.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}
