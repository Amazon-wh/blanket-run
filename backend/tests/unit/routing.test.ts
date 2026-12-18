import { expect, it, vi } from 'vitest';
import { RoutingService } from '../../src/modules/admin/routing';

it('preserves pickup order and includes the return leg when the road provider fails', async () => {
  const route = vi.fn().mockRejectedValue(new Error('Unreachable provider'));
  const result = await new RoutingService({ route }).optimize({
    origin: { latitude: 25.59, longitude: 85.14 },
    stops: [
      { stopId: 'pickup', label: 'Centre', location: { latitude: 25.60, longitude: 85.14 } },
      { stopId: 'delivery', label: 'Shelter', location: { latitude: 25.65, longitude: 85.14 } },
    ],
    roundTrip: true, preserveOrder: true,
  });
  expect(route).toHaveBeenCalledOnce();
  expect(result.source).toBe('HAVERSINE_ESTIMATE');
  expect(result.geometry).toBeNull();
  expect(result.orderedStops.map(({ stopId }) => stopId)).toEqual(['pickup', 'delivery']);
  expect(result.totalDistanceKm).toBeGreaterThan(12);
});
