import type { UserRole } from '../../types/common.types';

export const EVENT_ENVELOPE_VERSION = 1 as const;
export const DEFAULT_CONNECTION_TTL_SECONDS = 2 * 60 * 60; // 2 hours

export type RealtimeRoom =
  | 'admins'
  | `centre:${string}`
  | `shelter:${string}`
  | `volunteer:${string}`;

export type RealtimeEventName =
  | 'connection.ready'
  | 'room.subscribed'
  | 'room.unsubscribed'
  | 'donation.created'
  | 'donation.updated'
  | 'donation.verified'
  | 'inventory.updated'
  | 'bundle.created'
  | 'request.created'
  | 'request.updated'
  | 'reservation.updated'
  | 'delivery.updated'
  | 'volunteer.location.updated'
  | 'volunteer.status.updated'
  | 'heatmap.updated'
  | 'notification.created';

export interface RealtimeEventEnvelope<T = unknown> {
  eventId: string;
  event: string;
  timestamp: string;
  version: number;
  data: T;
}

export interface ConnectionRecord {
  connectionId: string;
  userId: string;
  role: UserRole;
  centerId?: string;
  shelterId?: string;
  volunteerId?: string;
  authorizedRooms: RealtimeRoom[];
  isDispatcher: boolean;
  connectedAt: string;
  expiresAt: string;
  ttl: number;
}

export interface RoomMembershipRecord {
  room: RealtimeRoom;
  connectionId: string;
  userId: string;
  role: UserRole;
  isDispatcher: boolean;
  joinedAt: string;
  expiresAt: string;
  ttl: number;
}

export interface EmitEventInput<T = unknown> {
  room: RealtimeRoom;
  event: RealtimeEventName | string;
  data: T;
  eventId?: string;
  version?: number;
  timestamp?: string;
  /**
   * When true, only connections with `isDispatcher === true` (e.g. ADMIN) receive the event.
   */
  requireDispatcher?: boolean;
  /**
   * When true, volunteer coordinate privacy filtering is applied for non-dispatchers.
   * Defaults to true.
   */
  protectVolunteerLocation?: boolean;
}

export interface EmitResult {
  eventId: string;
  room: RealtimeRoom;
  event: string;
  attempted: number;
  delivered: number;
  staleRemoved: number;
  skippedUnauthorized: number;
  failed: number;
}
