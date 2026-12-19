import { getRealtimeService } from './realtime.service';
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
  try {
    await getRealtimeService().emit(type, rooms, data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown realtime publishing error';
    console.error(`Realtime event ${type} could not be published: ${message}`);
  }
}
