import type { RealtimeRoom } from '../realtime/realtime.types';

export const DOMAIN_EVENT_SOURCE = 'blanket-run.domain' as const;
export const DOMAIN_EVENT_VERSION = 1 as const;
export const DEFAULT_EVENT_IDEMPOTENCY_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export type DomainEventDetailType =
  | 'donation.changed'
  | 'inventory.changed'
  | 'bundle.changed'
  | 'shelter.request.changed'
  | 'reservation.changed'
  | 'delivery.changed'
  | 'volunteer.changed';

export interface DomainEventDetail {
  eventId: string;
  event: DomainEventDetailType;
  version: number;
  timestamp: string;
  entityType: string;
  operation: 'INSERT' | 'MODIFY' | 'REMOVE';
  centerId?: string;
  shelterId?: string;
  volunteerId?: string;
  donationId?: string;
  requestId?: string;
  bundleId?: string;
  reservationId?: string;
  deliveryId?: string;
  geohash?: string;
  status?: string;
  urgency?: string;
  quantityDelta?: number;
  targetRooms: RealtimeRoom[];
  notifyUserIds: string[];
  /**
   * Coordinates are ONLY included in `volunteer.changed` events for dispatcher-only
   * internal routing and stripped before emitting to any non-dispatcher recipient.
   */
  latitude?: number;
  longitude?: number;
}
