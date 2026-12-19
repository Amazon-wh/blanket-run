import { ITEM_TYPES, type ItemType } from '../../types/common.types';
import { AnalyticsRepository } from './analytics.repository';
import type { AnalyticsHeatmap, AnalyticsRequest, AnalyticsSnapshot } from './analytics.types';

const numeric = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const CONSUMPTION_WINDOW_DAYS = 30;
const CONSUMPTION_EPSILON = 0.1;
const CRITICAL_DAYS = 3;
const HIGH_DAYS = 7;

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
    const [stocksByCentre, shelters, openRows, activeDeliveries] = await Promise.all([
      Promise.all(centres.map((centre) => this.repo.listStockForCentre(String(centre.centerId ?? '')))),
      this.repo.listActiveShelters(), this.repo.listOpenRequests(), this.repo.listActiveDeliveries(),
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
      let rows = await this.repo.listAllocationHistory(request.requestId);
      if (!rows.length) rows = await this.repo.listAllocations(request.requestId);
      const elapsedTimes = await Promise.all(rows.map(async (row) => {
        const deliveryId = String(row.deliveryId ?? '');
        const allocatedAt = typeof row.createdAt === 'string'
          ? row.createdAt
          : deliveryId ? (await this.repo.getDelivery(deliveryId))?.createdAt : undefined;
        if (typeof allocatedAt !== 'string') return null;
        const elapsed = Date.parse(allocatedAt) - Date.parse(request.createdAt!);
        return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null;
      }));
      const validTimes = elapsedTimes.filter((value): value is number => value !== null);
      return validTimes.length ? [Math.min(...validTimes)] : [];
    }))).flat().filter((value): value is number => value !== null);
    const movementsByCentre = await Promise.all(centres.map((centre) =>
      this.repo.listMovementsForCentre(String(centre.centerId ?? '')),
    ));
    const movements = movementsByCentre.flat();
    const now = Date.now();
    const consumptionWindowStart = now - CONSUMPTION_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const deliveredByType = new Map<ItemType, number>();
    for (const movement of movements) {
      const createdAt = Date.parse(String(movement.createdAt ?? ''));
      const itemType = movement.itemType as ItemType;
      if (movement.movementType === 'DELIVERED' && createdAt >= consumptionWindowStart && createdAt <= now && ITEM_TYPES.includes(itemType)) {
        deliveredByType.set(itemType, (deliveredByType.get(itemType) ?? 0) + numeric(movement.quantity));
      }
    }
    const incomingByType = new Map<ItemType, number>();
    for (const delivery of activeDeliveries) {
      if (delivery.status !== 'IN_TRANSIT') continue;
      const itemType = delivery.itemType as ItemType;
      if (ITEM_TYPES.includes(itemType)) {
        incomingByType.set(itemType, (incomingByType.get(itemType) ?? 0) + numeric(delivery.remainingQuantity));
      }
    }
    const movementTimes = new Map<string, { pickup?: number; delivery?: number }>();
    for (const movement of movements) {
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
    const reservedQuantity = movements.reduce((sum, movement) =>
      sum + (movement.movementType === 'RESERVED' ? numeric(movement.quantity) : 0), 0);
    const deliveredQuantity = movements.reduce((sum, movement) =>
      sum + (movement.movementType === 'DELIVERED' ? numeric(movement.quantity) : 0), 0);
    const unfulfilledDemand = ITEM_TYPES.map((itemType) => ({ itemType, quantity: demand.get(itemType) ?? 0 }));
    const demandIntelligence = ITEM_TYPES.map((itemType) => {
      const outstanding = demand.get(itemType) ?? 0;
      const available = availableByType.get(itemType) ?? 0;
      const incomingConfirmed = incomingByType.get(itemType) ?? 0;
      const averageDailyConsumption = (deliveredByType.get(itemType) ?? 0) / CONSUMPTION_WINDOW_DAYS;
      const estimatedDaysRemaining = (available + incomingConfirmed) /
        Math.max(averageDailyConsumption, CONSUMPTION_EPSILON);
      const urgencyBand: AnalyticsSnapshot['demandIntelligence'][number]['urgencyBand'] = estimatedDaysRemaining <= CRITICAL_DAYS
        ? 'CRITICAL'
        : estimatedDaysRemaining <= HIGH_DAYS ? 'HIGH' : 'NORMAL';
      return {
        itemType, outstanding, available, incomingConfirmed,
        averageDailyConsumption,
        estimatedDaysRemaining: Math.round(estimatedDaysRemaining * 100) / 100,
        urgencyBand,
      };
    });
    const total = requests.length;
    return {
      totals, requests: { open, fulfilled, total },
      medianAllocationTimeMinutes: median(allocations),
      medianDeliveryTimeMinutes: median(deliveryDurations),
      // Completion is delivered units divided by units ever reserved. Only
      // committed DELIVERED movements count as complete volume.
      completionRate: reservedQuantity ? Math.min(1, deliveredQuantity / reservedQuantity) : 0,
      unfulfilledDemand, demandIntelligence,
      generatedAt: new Date().toISOString(),
    };
  }
}

