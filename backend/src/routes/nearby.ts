import { Router } from 'express';
import { z } from 'zod';
import { DynamoRepository } from '../config/dynamodb';
import { authenticate } from '../middleware/authenticate';
import { authorize } from '../middleware/authorize';
import { validate } from '../middleware/validate';
import type { TokenVerifier } from '../services/tokenVerifier';
import { ITEM_TYPES } from '../types/common.types';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { getGeohashCellsForRadius, filterAndSortByRadius } from '../utils/geo';
import { InventoryRepository } from '../modules/inventory/inventory.repository';

const numeric = z.string().trim().min(1).transform(Number);
const common = z.object({
  lat: numeric.pipe(z.number().finite().min(-90).max(90)),
  lng: numeric.pipe(z.number().finite().min(-180).max(180)),
  radiusKm: numeric.pipe(z.number().positive().max(200)).default('15'),
  limit: numeric.pipe(z.number().int().min(1).max(100)).default('20'),
});
const centreQuery = common.extend({
  itemType: z.enum(ITEM_TYPES).optional(),
  minAvailable: numeric.pipe(z.number().int().nonnegative()).default('0'),
}).strict();
const volunteerQuery = common.extend({
  minCapacity: numeric.pipe(z.number().int().nonnegative()).default('1'),
  onlyAvailable: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
}).strict();

async function mapNearbyBatches<T, R>(values: T[], visit: (value: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < values.length; i += 8) {
    results.push(...await Promise.all(values.slice(i, i + 8).map(visit)));
  }
  return results;
}

export function createNearbyRouter(tokenVerifier?: TokenVerifier, db = new DynamoRepository()): Router {
  const router = Router();
  const inventory = new InventoryRepository(db);
  async function search(query: z.output<typeof common>, kind: 'centre' | 'volunteer', onlyAvailable = false) {
    const origin = { latitude: query.lat, longitude: query.lng };
    const { radiusKm } = query;
    let cells: string[];
    try {
      cells = getGeohashCellsForRadius(origin.latitude, origin.longitude, radiusKm, 5, 1024);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw ApiError.validationError('Search exceeds 1024 geohash cells. Reduce radiusKm.');
    }
    const index = onlyAvailable ? 'GSI3' : 'GSI2';
    const pages = await mapNearbyBatches(cells, async (cell) => {
      const rows: Record<string, unknown>[] = [];
      let cursor: Record<string, unknown> | undefined;
      do {
        const page = await db.queryItems<Record<string, unknown>>({
          IndexName: index,
          KeyConditionExpression: `${index}PK = :pk AND begins_with(${index}SK, :prefix)`,
          ExpressionAttributeValues: {
            ':pk': onlyAvailable ? 'VOLUNTEER#AVAILABLE' : `GEO#${cell}`,
            ':prefix': onlyAvailable ? `${cell}#` : kind === 'centre' ? 'CENTER#' : 'VOLUNTEER#',
          },
          ExclusiveStartKey: cursor,
        });
        rows.push(...page.items);
        cursor = page.lastEvaluatedKey;
      } while (cursor);
      return rows;
    });
    const candidates = new Map<string, {
      id: string; latitude: number; longitude: number; row: Record<string, unknown>;
    }>();
    for (const row of pages.flat()) {
      const id = kind === 'centre' ? row.centerId : row.volunteerId;
      const { latitude, longitude } = row;
      if (typeof id !== 'string' || !id || typeof latitude !== 'number' ||
        !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
        typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180) continue;
      if (kind === 'centre' && row.status !== 'ACTIVE') continue;
      if (onlyAvailable && row.availability !== 'AVAILABLE') continue;
      candidates.set(id, { id, latitude, longitude, row });
    }
    const ranked = filterAndSortByRadius(origin, [...candidates.values()], radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm || a.id.localeCompare(b.id));
    return { origin, radiusKm, ranked };
  }

  router.get('/centres/nearby', authenticate(tokenVerifier),
    authorize('VOLUNTEER', 'CENTRE_OPERATOR', 'SHELTER_OPERATOR', 'ADMIN'),
    validate({ query: centreQuery }), asyncHandler(async (req, res) => {
      const query = req.query as unknown as z.output<typeof centreQuery>;
      const { origin, radiusKm, ranked } = await search(query, 'centre');
      const centres = [];
      for (let i = 0; i < ranked.length && centres.length < query.limit; i += 8) {
        const batch = await mapNearbyBatches(ranked.slice(i, i + 8), async (candidate) => {
          const { id, latitude, longitude, distanceKm, row } = candidate;
          const stock = query.itemType || query.minAvailable > 0 ? await inventory.getCentreInventory(id) : [];
          const selected = query.itemType ? stock.filter((item) => item.itemType === query.itemType) : stock;
          if (query.minAvailable > 0 && !selected.some((item) => item.available >= query.minAvailable)) return null;
          return {
            centerId: id, name: row.name, location: { latitude, longitude },
            geohash: row.geohash, distanceKm,
            ...(query.itemType ? { inventory: Object.fromEntries(selected.map((item) => [
              item.itemType, {
                available: item.available, reserved: item.reserved, pickedUp: item.pickedUp,
                delivered: item.delivered, totalReceived: item.totalReceived,
              },
            ])) } : {}),
          };
        });
        centres.push(...batch.filter((centre) => centre !== null));
      }
      res.json({ success: true, data: { origin, radiusKm, centres: centres.slice(0, query.limit) } });
    }));

  router.get('/volunteers/nearby', authenticate(tokenVerifier), authorize('ADMIN'),
    validate({ query: volunteerQuery }), asyncHandler(async (req, res) => {
      const query = req.query as unknown as z.output<typeof volunteerQuery>;
      const { origin, radiusKm, ranked } = await search(query, 'volunteer', query.onlyAvailable);
      const volunteers = ranked
        .filter(({ row }) => typeof row.carryingCapacity === 'number' && row.carryingCapacity >= query.minCapacity)
        .slice(0, query.limit)
        .map(({ id, distanceKm, row }) => ({
          volunteerId: id, name: row.name, status: row.availability,
          vehicleType: row.vehicleType, capacityUnits: row.carryingCapacity,
          geohash: row.geohash, distanceKm,
        }));
      res.json({ success: true, data: { origin, radiusKm, volunteers } });
    }));
  return router;
}
