import { getEnv } from '../../config/env';
import { realtime } from './realtime.service';
import type { RealtimeRoom } from './realtime.types';

export function resourceRooms(input: {
  centerId?: string;
  shelterId?: string;
  volunteerId?: string;
}): RealtimeRoom[] {
  return [
    'admins',
    ...(input.centerId ? [`centre:${input.centerId}` as const] : []),
    ...(input.shelterId ? [`shelter:${input.shelterId}` as const] : []),
    ...(input.volunteerId ? [`volunteer:${input.volunteerId}` as const] : []),
  ];
}

export async function emitRealtime(type: string, rooms: RealtimeRoom[], data: Record<string, unknown>): Promise<void> {
  // Local tests and offline development have no API Gateway management endpoint.
  // Avoid making AWS SDK credential lookups from the request path in that mode.
  if (!getEnv().WEBSOCKET_MANAGEMENT_ENDPOINT) return;

  try {
    await Promise.all(rooms.map((room) => realtime.emit({ room, event: type, data })));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown realtime publishing error';
    console.error(`Realtime event ${type} could not be published: ${message}`);
  }
}
