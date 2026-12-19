import { ITEM_TYPES, type ItemType } from '../../types/common.types';
import { AnalyticsRepository } from './analytics.repository';
import type { AnalyticsHeatmap, AnalyticsRequest, AnalyticsSnapshot } from './analytics.types';

const numeric = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;

function median(values: number[]): number | null {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const value = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return Math.round(value / 60_000 * 100) / 100;
}

export class AnalyticsService {
  constructor(private readonly repo = new AnalyticsRepository()) {}

  async getHeatmap(): Promise<AnalyticsHeatmap> {
    const [centres, shelters] = await Promise.all([
      this.repo.listActiveCentres(), this.repo.listActiveShelters(),
    ]);
    const supply = new Map<string, number>();
    const demand = new Map<string, number>();
    await Promise.all(centres.map(async (centre) => {
      const geohash = String(centre.geohash ?? '');
      if (!geohash) return;
      const stock = await this.repo.listStockForCentre(String(centre.centerId ?? ''));
      const quantity = stock.reduce((sum, row) => sum + numeric(row.available), 0);
      supply.set(geohash, (supply.get(geohash) ?? 0) + quantity);
    }));
    await Promise.all(shelters.map(async (shelter) => {
      const geohash = String(shelter.geohash ?? '');
      if (!geohash) return;
      const requests = await this.repo.listRequestsForShelter(String(shelter.shelterId ?? ''));
      const quantity = requests.reduce((sum, request) => {
        if (request.status === 'CANCELLED' || request.status === 'FULFILLED') return sum;
        const lines = Array.isArray(request.items) ? request.items as Array<{ outstandingQuantity?: unknown }> : [];
        return sum + lines.reduce((lineSum, line) => lineSum + numeric(line.outstandingQuantity), 0);
      }, 0);
      demand.set(geohash, (demand.get(geohash) ?? 0) + quantity);
    }));
    return {
      supply: [...supply].map(([geohash, quantity]) => ({ geohash, quantity })),
      demand: [...demand].map(([geohash, quantity]) => ({ geohash, quantity })),
    };
  }

  async getSnapshot(): Promise<AnalyticsSnapshot> {
    const centres = await this.repo.listActiveCentres();
    const [stocksByCentre, shelters, openRows] = await Promise.all([
      Promise.all(centres.map((centre) => this.repo.listStockForCentre(String(centre.centerId ?? '')))),
      this.repo.listActiveShelters(), this.repo.listOpenRequests(),
    ]);
    const stock = stocksByCentre.flat();
    const totals = { totalReceived: 0, available: 0, reserved: 0, pickedUp: 0, delivered: 0 };
    const availableByType = new Map<ItemType, number>();
    for (const row of stock) {
      totals.totalReceived += numeric(row.totalReceived);
      totals.available += numeric(row.available);
      totals.reserved += numeric(row.reserved);
      totals.pickedUp += numeric(row.pickedUp);
      totals.delivered += numeric(row.delivered);
      const type = row.itemType as ItemType;
      if (ITEM_TYPES.includes(type)) availableByType.set(type, (availableByType.get(type) ?? 0) + numeric(row.available));
    }

    const allRequests = (await Promise.all(shelters.map((shelter) =>
      this.repo.listRequestsForShelter(String(shelter.shelterId ?? '')),
    ))).flat() as AnalyticsRequest[];
    // The open GSI is the fast authoritative source for open count; union it with
    // shelter partition reads to include terminal requests in totals.
    const requests = allRequests;
    const open = openRows.length;
    const fulfilled = requests.filter((request) => request.status === 'FULFILLED').length;
    const demand = new Map<ItemType, number>();
    for (const request of requests) {
      if (request.status === 'CANCELLED' || request.status === 'FULFILLED') continue;
      for (const line of request.items ?? []) {
        if (ITEM_TYPES.includes(line.itemType)) demand.set(line.itemType, (demand.get(line.itemType) ?? 0) + numeric(line.outstandingQuantity));
      }
    }
    const allocations = (await Promise.all(requests.map(async (request) => {
      if (!request.requestId || !request.createdAt) return [];
      const rows = await this.repo.listAllocations(request.requestId);
      return Promise.all(rows.map(async (row) => {
        const deliveryId = String(row.deliveryId ?? '');
        const delivery = deliveryId ? await this.repo.getDelivery(deliveryId) : null;
        const allocatedAt = typeof row.createdAt === 'string' ? row.createdAt : delivery?.createdAt;
        if (typeof allocatedAt !== 'string') return null;
        const elapsed = Date.parse(allocatedAt) - Date.parse(request.createdAt!);
        return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null;
      }));
    }))).flat().filter((value): value is number => value !== null);
    const movementsByCentre = await Promise.all(centres.map((centre) =>
      this.repo.listMovementsForCentre(String(centre.centerId ?? '')),
    ));
    const movementTimes = new Map<string, { pickup?: number; delivery?: number }>();
    for (const movement of movementsByCentre.flat()) {
      const reservationId = String(movement.sourceId ?? '');
      if (!reservationId) continue;
      const timestamp = Date.parse(String(movement.createdAt ?? ''));
      if (!Number.isFinite(timestamp)) continue;
      const times = movementTimes.get(reservationId) ?? {};
      if (movement.movementType === 'PICKED_UP') times.pickup ??= timestamp;
      if (movement.movementType === 'DELIVERED') times.delivery = Math.max(times.delivery ?? 0, timestamp);
      movementTimes.set(reservationId, times);
    }
    const deliveryDurations = [...movementTimes.values()]
      .filter((times): times is { pickup: number; delivery: number } =>
        times.pickup !== undefined && times.delivery !== undefined && times.delivery >= times.pickup,
      )
      .map(({ pickup, delivery }) => delivery - pickup);
    const unfulfilledDemand = ITEM_TYPES.map((itemType) => ({ itemType, quantity: demand.get(itemType) ?? 0 }));
    const demandIntelligence = ITEM_TYPES.map((itemType) => {
      const outstanding = demand.get(itemType) ?? 0;
      const available = availableByType.get(itemType) ?? 0;
      return { itemType, outstanding, available, estimatedDaysRemaining: null };
    });
    const total = requests.length;
    return {
      totals, requests: { open, fulfilled, total },
      medianAllocationTimeMinutes: median(allocations),
      medianDeliveryTimeMinutes: median(deliveryDurations),
      completionRate: total ? fulfilled / total : 0,
      unfulfilledDemand, demandIntelligence,
      generatedAt: new Date().toISOString(),
    };
  }
}

