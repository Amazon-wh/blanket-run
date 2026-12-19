import { apiClient } from './apiClient';
import { mockStore } from './mockStore';
import type { GeoPoint, InventoryAggregate, ItemType, Reservation, UrgencyLevel } from '../types/domain';

export interface MapCentre { centerId: string; name: string; location: GeoPoint; inventory: InventoryAggregate[] }
export interface MapShelter { shelterId: string; name: string; location: GeoPoint }
export interface MapVolunteer { volunteerId: string; vehicleType: string; carryingCapacity: number; location: GeoPoint }
export interface MapRequest {
  requestId: string;
  shelterId: string;
  items: Array<{ itemType: ItemType; requestedQuantity: number; allocatedQuantity: number; fulfilledQuantity: number; outstandingQuantity: number }>;
  status: string;
  urgency: UrgencyLevel;
  createdAt: string;
  emergencyReason?: string;
}
export interface MapDelivery {
  deliveryId: string; requestId: string; centerId: string; shelterId: string; volunteerId: string;
  status: string; itemType: ItemType; urgency: UrgencyLevel; quantity: number;
  deliveredQuantity: number; remainingQuantity: number; route: GeoPoint[];
  reallocationRequired: boolean; hasPendingReceipt: boolean; expiresAt: string; updatedAt?: string; pickedUpAt?: string;
}
export interface MapSnapshot {
  centres: MapCentre[]; shelters: MapShelter[]; volunteers: MapVolunteer[]; requests: MapRequest[]; activeDeliveries: MapDelivery[];
}
export interface Match {
  rank?: number;
  score: number;
  scoreBreakdown: Record<string, number>;
  allocations: Array<{ centerId: string; centerName: string; allocatedQuantity: number; bundleId?: string }>;
  volunteer: { volunteerId: string; name: string; vehicleType: string; capacityUnits: number };
  routeEstimate: { distanceKm: number; durationMinutes: number; source: string };
  origin: GeoPoint; pickup: GeoPoint; destination: GeoPoint;
}
export interface Recommendation { itemType: ItemType; recommendations: Match[]; splitRecommendation: Match[] }
export interface Assignment { centerId: string; requestId: string; itemType: ItemType; quantity: number; bundleId?: string; volunteerId: string }
export interface Destination { requestId: string; shelterId: string; shelterName: string; distanceKm: number; urgency: UrgencyLevel; location: GeoPoint }
export interface AuditEvent { eventId: string; createdAt: string; action: string; reason: string; actorId: string; quantity?: number }
export interface RoutePreview { totalDistanceKm: number; totalDurationMinutes: number; source: string; geometry: Array<[number, number]> | null }
type Page<T> = { data: T; nextCursor?: string };
type Layer = keyof MapSnapshot;

async function all<T>(path: string, prefix = '?'): Promise<T[]> {
  const data: T[] = [];
  let cursor: string | undefined;
  do {
    const page: Page<T[]> = await apiClient.get(cursor ? `${path}${prefix}cursor=${encodeURIComponent(cursor)}` : path);
    data.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return data;
}

async function layer<K extends Layer>(name: K): Promise<MapSnapshot[K]> {
  return await all(`/admin/map-data?layer=${name}&limit=50`, '&') as MapSnapshot[K];
}

export function adminApi(demo: boolean) {
  return {
    async snapshot(): Promise<MapSnapshot> {
      if (demo) return mockStore.adminSnapshot();
      const [centres, shelters, volunteers, requests, activeDeliveries] = await Promise.all([
        layer('centres'), layer('shelters'), layer('volunteers'), layer('requests'), layer('activeDeliveries'),
      ]);
      return { centres, shelters, volunteers, requests, activeDeliveries };
    },
    async recommend(requestId: string, itemType: ItemType, split: boolean): Promise<Recommendation> {
      if (demo) return mockStore.adminRecommend(requestId, itemType);
      return (await apiClient.post<Page<Recommendation>>('/matching/recommend', {
        requestId, itemType, allowSplitAllocation: split,
      })).data;
    },
    async assign(assignments: Assignment[], idempotencyKey: string, overrideReason?: string): Promise<Reservation[]> {
      if (demo) return assignments.map((input) => mockStore.adminAssign(input, idempotencyKey, overrideReason));
      return (await apiClient.post<Page<Reservation[]>>('/dispatch/assign', { assignments, overrideReason }, { idempotencyKey })).data;
    },
    async reassign(deliveryId: string, target: { requestId: string } | { volunteerId: string }, reason: string, idempotencyKey: string) {
      if (demo) return mockStore.adminReassign(deliveryId, target, reason);
      await apiClient.post('/dispatch/reassign', { deliveryId, ...target, reason }, { idempotencyKey });
    },
    async destinations(deliveryId: string): Promise<Destination[]> {
      if (demo) return mockStore.adminDestinations(deliveryId);
      return (await apiClient.get<Page<Destination[]>>(`/dispatch/reallocation/${encodeURIComponent(deliveryId)}`)).data;
    },
    async markEmergency(requestId: string, reason: string) {
      if (demo) return mockStore.adminEmergency(requestId, reason);
      await apiClient.post('/admin/emergency', { requestId, reason });
    },
    async audit(requestId: string): Promise<AuditEvent[]> {
      if (demo) return mockStore.adminAudit(requestId);
      return all(`/admin/requests/${encodeURIComponent(requestId)}/audit`);
    },
    async route(points: GeoPoint[]): Promise<RoutePreview> {
      if (demo) return mockStore.adminRoute(points);
      return (await apiClient.post<Page<RoutePreview>>('/routes/optimize', {
        origin: points[0], roundTrip: false, preserveOrder: true,
        stops: points.slice(1).map((location, index) => ({ stopId: String(index + 1), label: `Stop ${index + 1}`, location })),
      })).data;
    },
  };
}
