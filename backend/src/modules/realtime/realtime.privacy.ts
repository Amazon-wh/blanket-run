import { encodeGeohash } from '../../utils/geohash';

const EXACT_COORDINATE_KEYS = new Set([
  'latitude',
  'longitude',
  'lat',
  'lng',
  'lon',
]);

const SENSITIVE_LOCATION_OBJECT_KEYS = new Set([
  'coordinates',
  'exactlocation',
  'volunteerlocation',
  'driverlocation',
  'position',
  'geo',
]);

function extractValidLatLon(
  obj: Record<string, unknown>,
): { latitude: number; longitude: number } | null {
  const lat =
    typeof obj.latitude === 'number'
      ? obj.latitude
      : typeof obj.lat === 'number'
        ? obj.lat
        : undefined;
  const lon =
    typeof obj.longitude === 'number'
      ? obj.longitude
      : typeof obj.lng === 'number'
        ? obj.lng
        : typeof obj.lon === 'number'
          ? obj.lon
          : undefined;

  if (
    lat !== undefined &&
    lon !== undefined &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  ) {
    return { latitude: lat, longitude: lon };
  }
  return null;
}

function sanitizeCoordinatesDeep(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeCoordinatesDeep(item, depth + 1));
  }
  if (typeof value !== 'object') {
    return value;
  }

  const input = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  const directCoords = extractValidLatLon(input);
  let hasApproxCell = typeof input.approximateCell === 'string';
  if (directCoords && !hasApproxCell) {
    out.approximateCell = encodeGeohash(directCoords.latitude, directCoords.longitude, 5);
    hasApproxCell = true;
  }

  for (const [key, entryValue] of Object.entries(input)) {
    const lowerKey = key.toLowerCase();
    if (EXACT_COORDINATE_KEYS.has(lowerKey)) {
      continue;
    }

    if (SENSITIVE_LOCATION_OBJECT_KEYS.has(lowerKey)) {
      if (typeof entryValue === 'object' && entryValue !== null && !Array.isArray(entryValue)) {
        const nestedCoords = extractValidLatLon(entryValue as Record<string, unknown>);
        if (nestedCoords && !hasApproxCell) {
          out.approximateCell = encodeGeohash(nestedCoords.latitude, nestedCoords.longitude, 5);
          hasApproxCell = true;
        }
      }
      continue;
    }

    out[key] = sanitizeCoordinatesDeep(entryValue, depth + 1);
  }

  return out;
}

/**
 * Protects exact GPS coordinates from non-dispatcher recipients across ALL nested
 * objects, arrays, and location aliases — regardless of whether `volunteerId` appears
 * at the top level.
 *
 * - Only server-derived `recipient.isDispatcher === true` receives exact coordinates.
 * - Client-supplied flags inside `data` are never trusted.
 */
export function filterEventDataForRecipient(
  _event: string,
  data: unknown,
  recipient: { isDispatcher: boolean; userId?: string },
  protectVolunteerLocation = true,
): unknown {
  if (!protectVolunteerLocation || recipient.isDispatcher) {
    return data;
  }

  return sanitizeCoordinatesDeep(data);
}
