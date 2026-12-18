import { apiClient, ApiClientError, apiRequest } from './apiClient';
import { mockStore } from './mockStore';
import type { Delivery, GeoPoint, ReceiptInput, Reservation, TaskOffer, VolunteerProfile } from '../types/domain';

type Envelope<T> = { data: T; nextCursor?: string };
type Availability = 'AVAILABLE' | 'OFFLINE';
interface VolunteerDto {
  volunteerId: string;
  name: string;
  availability: Availability;
  carryingCapacity: number;
  vehicleType: string;
  latitude: number;
  longitude: number;
  geohash?: string;
}

function volunteerView(profile: VolunteerDto): VolunteerProfile {
  return {
    volunteerId: profile.volunteerId, name: profile.name, status: profile.availability,
    capacityUnits: profile.carryingCapacity, vehicleType: profile.vehicleType,
    ...(profile.geohash && { location: { latitude: profile.latitude, longitude: profile.longitude } }),
  };
}

export function dispatchApi(demo: boolean, actorId: string, shelterId?: string) {
  return {
    async profile(): Promise<VolunteerProfile | null> {
      if (demo) return mockStore.getVolunteer();
      try {
        return volunteerView((await apiClient.get<Envelope<VolunteerDto>>('/volunteers/me')).data);
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 404) return null;
        throw error;
      }
    },

    async setup(input: GeoPoint & { name: string; carryingCapacity: number; vehicleType: string; location: string }) {
      return volunteerView((await apiRequest<Envelope<VolunteerDto>>('/volunteers/profile', { method: 'PUT', body: input })).data);
    },

    async setAvailability(status: Availability, location?: GeoPoint): Promise<VolunteerProfile> {
      if (demo) return mockStore.setAvailability(status);
      return volunteerView((await apiClient.patch<Envelope<VolunteerDto>>('/volunteers/status', { status, ...location })).data);
    },

    async offers(cursor?: string): Promise<Envelope<TaskOffer[]>> {
      if (demo) return { data: mockStore.getOffers(actorId) };
      return apiClient.get(`/volunteers/offers?limit=6${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    },

    async claim(offer: TaskOffer, idempotencyKey: string): Promise<Reservation> {
      if (demo) return mockStore.claimOffer(offer, actorId, idempotencyKey);
      const { centerId, requestId, itemType, quantity, bundleId } = offer;
      return (await apiClient.post<Envelope<Reservation>>('/reservations',
        { centerId, requestId, itemType, quantity, bundleId }, { idempotencyKey })).data;
    },

    async tasks(cursor?: string): Promise<Envelope<Delivery[]>> {
      if (demo) return { data: mockStore.listDeliveries(actorId, shelterId) };
      const path = shelterId === undefined ? '/volunteers/tasks' : '/shelters/receipts';
      return apiClient.get(`${path}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    },

    async task(id: string): Promise<Delivery> {
      if (demo) return mockStore.getDelivery(id, actorId);
      return (await apiClient.get<Envelope<Delivery>>(`/deliveries/${encodeURIComponent(id)}`)).data;
    },

    async reservation(task: Delivery, operation: 'confirm' | 'cancel') {
      if (demo) return mockStore.updateReservation(task.deliveryId, actorId, operation);
      await apiClient.post(`/reservations/${encodeURIComponent(task.reservationId)}/${operation}`);
    },

    async pickup(id: string, qrTokenId: string): Promise<Delivery> {
      if (demo) return mockStore.pickup(id, actorId, qrTokenId);
      return (await apiClient.post<Envelope<Delivery>>(`/deliveries/${encodeURIComponent(id)}/pickup`, { qrTokenId })).data;
    },

    async complete(id: string, input: ReceiptInput, idempotencyKey: string): Promise<Delivery> {
      if (demo) return mockStore.completeDelivery(id, actorId, input, idempotencyKey, shelterId);
      return (await apiClient.post<Envelope<Delivery>>(`/deliveries/${encodeURIComponent(id)}/complete`, input, { idempotencyKey })).data;
    },
  };
}

export function dispatchError(error: unknown) {
  if (error instanceof ApiClientError) return `[${error.code}] ${error.message}`;
  return error instanceof Error ? error.message : 'Unable to update dispatch.';
}
