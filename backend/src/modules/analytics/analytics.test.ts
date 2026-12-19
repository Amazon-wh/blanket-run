import { describe, expect, it, vi } from 'vitest';
import { AnalyticsService } from './analytics.service';

describe('AnalyticsService', () => {
  it('aggregates stock and request metrics without treating reservations as deliveries', async () => {
    const now = Date.now();
    const minutesAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
    const repo = {
      listActiveCentres: vi.fn().mockResolvedValue([{ centerId: 'c1', geohash: 'u4pru' }]),
      listActiveShelters: vi.fn().mockResolvedValue([{ shelterId: 's1', geohash: 'u4pru' }]),
      listOpenRequests: vi.fn().mockResolvedValue([{ requestId: 'r1' }]),
      listActiveDeliveries: vi.fn().mockResolvedValue([
        { status: 'IN_TRANSIT', itemType: 'BLANKET', remainingQuantity: 4 },
        { status: 'ASSIGNED', itemType: 'JACKET', remainingQuantity: 9 },
      ]),
      listStockForCentre: vi.fn().mockResolvedValue([{
        itemType: 'BLANKET', totalReceived: 10, available: 4, reserved: 3, pickedUp: 2, delivered: 1,
      }]),
      listRequestsForShelter: vi.fn().mockResolvedValue([
        {
          requestId: 'r1', createdAt: '2025-01-01T00:00:00.000Z', status: 'OPEN',
          items: [{ itemType: 'BLANKET', outstandingQuantity: 5 }],
        },
        {
          requestId: 'r2', createdAt: '2025-01-01T00:00:00.000Z', status: 'FULFILLED', items: [],
        },
      ]),
      listAllocationHistory: vi.fn(async (requestId: string) => requestId === 'r1'
        ? [
            { createdAt: '2025-01-01T00:01:00.000Z', deliveryId: 'd1' },
            { createdAt: '2025-01-01T00:09:00.000Z', deliveryId: 'd2' },
          ]
        : [{ createdAt: '2025-01-01T00:05:00.000Z', deliveryId: 'd3' }]),
      listAllocations: vi.fn().mockResolvedValue([]),
      getDelivery: vi.fn(),
      listMovementsForCentre: vi.fn().mockResolvedValue([
        { sourceId: 'res1', movementType: 'RESERVED', quantity: 10, itemType: 'BLANKET', createdAt: minutesAgo(8) },
        { sourceId: 'res1', movementType: 'PICKED_UP', quantity: 10, itemType: 'BLANKET', createdAt: minutesAgo(6) },
        { sourceId: 'res1', movementType: 'DELIVERED', quantity: 2, itemType: 'BLANKET', createdAt: minutesAgo(3) },
        { sourceId: 'res1', movementType: 'DELIVERED', quantity: 1, itemType: 'BLANKET', createdAt: minutesAgo(2) },
        { sourceId: 'res2', movementType: 'RESERVED', quantity: 2, itemType: 'BLANKET', createdAt: minutesAgo(12) },
        { sourceId: 'res2', movementType: 'PICKED_UP', quantity: 2, itemType: 'BLANKET', createdAt: minutesAgo(9) },
        { sourceId: 'res2', movementType: 'DELIVERED', quantity: 3, itemType: 'BLANKET', createdAt: minutesAgo(5) },
      ]),
    };

    const snapshot = await new AnalyticsService(repo as never).getSnapshot();

    expect(snapshot.totals).toEqual({ totalReceived: 10, available: 4, reserved: 3, pickedUp: 2, delivered: 1 });
    expect(snapshot.requests).toEqual({ open: 1, fulfilled: 1, total: 2 });
    expect(snapshot.unfulfilledDemand).toContainEqual({ itemType: 'BLANKET', quantity: 5 });
    expect(snapshot.medianAllocationTimeMinutes).toBe(3);
    expect(snapshot.medianDeliveryTimeMinutes).toBe(4);
    expect(snapshot.completionRate).toBe(0.5);
    expect(snapshot.demandIntelligence).toContainEqual(expect.objectContaining({
      itemType: 'BLANKET', available: 4, incomingConfirmed: 4,
      averageDailyConsumption: 0.2, estimatedDaysRemaining: 40, urgencyBand: 'NORMAL',
    }));
    expect(repo.getDelivery).not.toHaveBeenCalled();
  });

  it('aggregates heatmap stock and open demand by geohash without returning profiles', async () => {
    const repo = {
      listActiveCentres: vi.fn().mockResolvedValue([
        { centerId: 'c1', geohash: 'u4pru', latitude: 1, longitude: 2 },
        { centerId: 'c2', geohash: 'u4pru', latitude: 3, longitude: 4 },
      ]),
      listActiveShelters: vi.fn().mockResolvedValue([
        { shelterId: 's1', geohash: 'u4pru', name: 'Private name' },
        { shelterId: 's2', geohash: 'u4prv', name: 'Another private name' },
      ]),
      listStockForCentre: vi.fn(async (centerId: string) => [{
        available: centerId === 'c1' ? 4 : 6,
      }]),
      listRequestsForShelter: vi.fn(async (shelterId: string) => shelterId === 's1'
        ? [
            { status: 'OPEN', items: [{ outstandingQuantity: 4 }] },
            { status: 'CANCELLED', items: [{ outstandingQuantity: 99 }] },
          ]
        : [
            { status: 'PARTIALLY_ALLOCATED', items: [{ outstandingQuantity: 2 }] },
            { status: 'FULFILLED', items: [{ outstandingQuantity: 100 }] },
          ]),
    };

    const heatmap = await new AnalyticsService(repo as never).getHeatmap();

    expect(heatmap).toEqual({
      supply: [{ geohash: 'u4pru', quantity: 10 }],
      demand: [{ geohash: 'u4pru', quantity: 4 }, { geohash: 'u4prv', quantity: 2 }],
    });
    expect(JSON.stringify(heatmap)).not.toContain('Private name');
    expect(JSON.stringify(heatmap)).not.toContain('latitude');
  });
});
