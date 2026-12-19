import type { AuthenticatedUser } from '../../types/common.types';

export type RealtimeRoom = 'admins' | `centre:${string}` | `shelter:${string}` | `volunteer:${string}`;

export interface RealtimeEvent<T = Record<string, unknown>> {
  eventId: string;
  timestamp: string;
  version: 1;
  type: string;
  data: T;
}

export interface WebSocketEvent {
  requestContext: {
    routeKey: string;
    connectionId: string;
    domainName: string;
    stage: string;
  };
  queryStringParameters?: Record<string, string | undefined> | null;
  headers?: Record<string, string | undefined> | null;
}

export function roomsForUser(user: AuthenticatedUser): RealtimeRoom[] {
  switch (user.role) {
    case 'ADMIN': return ['admins'];
    case 'CENTRE_OPERATOR': return user.centerId ? [`centre:${user.centerId}`] : [];
    case 'SHELTER_OPERATOR': return user.shelterId ? [`shelter:${user.shelterId}`] : [];
    case 'VOLUNTEER': return [`volunteer:${user.userId}`];
    default: return [];
  }
}
