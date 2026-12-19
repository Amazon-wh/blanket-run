import { describe, expect, it, vi } from 'vitest';
import { AnalyticsService } from './analytics.service';

describe('AnalyticsService', () => {
  it('aggregates stock, open and fulfilled requests without counting reserved stock as delivered', async () => {
    const repo = {
      listActiveCentres: vi.fn().mockResolvedValue([{ centerId: 'c1' }]),
      listActiveShelters: vi.fn().mockResolvedValue([{ shelterId: 's1' }]),
      listOpenRequests: vi.fn().mockResolvedValue([{ requestId: 'r1' }]),
      listActiveDeliveries: vi.fn().mockResolvedValue([]),
      listStockForCentre: vi.fn().mockResolvedValue([{
        itemType: 'BLANKET', totalReceived: 10, available: 4, reserved: 3, pickedUp: 2, delivered: 1,
      }]),
      listRequestsForShelter: vi.fn().mockResolvedValue([
        { requestId: 'r1', status: 'OPEN', items: [{ itemType: 'BLANKET', outstandingQuantity: 5 }] },
        { requestId: 'r2', status: 'FULFILLED', items: [] },
      ]),
    };
    const snapshot = await new AnalyticsService(repo as never).getSnapshot();
    expect(snapshot.totals).toEqual({ totalReceived: 10, available: 4, reserved: 3, pickedUp: 2, delivered: 1 });
    expect(snapshot.requests).toEqual({ open: 1, fulfilled: 1, total: 2 });
    expect(snapshot.unfulfilledDemand).toContainEqual({ itemType: 'BLANKET', quantity: 5 });
  });
});

