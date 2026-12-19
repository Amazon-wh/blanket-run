import type { AuthenticatedUser } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import { roomNameSchema } from './realtime.schemas';
import type { ConnectionRecord, RealtimeRoom } from './realtime.types';

export type ParsedRoom =
  | { type: 'admins' }
  | { type: 'centre'; id: string }
  | { type: 'shelter'; id: string }
  | { type: 'volunteer'; id: string };

export function parseRoom(rawRoom: string): ParsedRoom {
  const checked = roomNameSchema.safeParse(rawRoom);
  if (!checked.success) {
    throw ApiError.badRequest('Invalid room identifier');
  }

  const room = checked.data;
  if (room === 'admins') {
    return { type: 'admins' };
  }
  const sep = room.indexOf(':');
  const prefix = room.slice(0, sep);
  const id = room.slice(sep + 1);
  if (prefix === 'centre' || prefix === 'shelter' || prefix === 'volunteer') {
    return { type: prefix, id };
  }
  throw ApiError.badRequest('Invalid room identifier');
}

export interface ServerSideMembershipContext {
  /**
   * Authoritative centre IDs the user is allowed to manage (from verified token
   * and/or centre.operatorUserIds lookup).
   */
  authorizedCenterIds?: string[];
  /**
   * Authoritative shelter IDs the user owns (from verified token and/or shelter profile).
   */
  authorizedShelterIds?: string[];
}

export function isDispatcherRole(user: Pick<AuthenticatedUser, 'role'>): boolean {
  return user.role === 'ADMIN';
}

export function computeAuthorizedRooms(
  user: AuthenticatedUser,
  ctx?: ServerSideMembershipContext,
): RealtimeRoom[] {
  const rooms = new Set<RealtimeRoom>();

  if (user.role === 'ADMIN') {
    rooms.add('admins');
  }

  if (user.role === 'CENTRE_OPERATOR') {
    if (user.centerId) {
      rooms.add(`centre:${user.centerId}`);
    }
    for (const id of ctx?.authorizedCenterIds ?? []) {
      rooms.add(`centre:${id}`);
    }
  }

  if (user.role === 'SHELTER_OPERATOR') {
    if (user.shelterId) {
      rooms.add(`shelter:${user.shelterId}`);
    }
    for (const id of ctx?.authorizedShelterIds ?? []) {
      rooms.add(`shelter:${id}`);
    }
  }

  if (user.role === 'VOLUNTEER') {
    rooms.add(`volunteer:${user.userId}`);
  }

  return Array.from(rooms);
}

/**
 * Checks whether a user (with authoritative server-side context) may subscribe to or
 * receive messages from `room`.
 */
export function canAccessRoom(
  user: Pick<AuthenticatedUser, 'userId' | 'role' | 'centerId' | 'shelterId'>,
  room: RealtimeRoom,
  ctx?: ServerSideMembershipContext,
): boolean {
  let parsed: ParsedRoom;
  try {
    parsed = parseRoom(room);
  } catch {
    return false;
  }

  if (parsed.type === 'admins') {
    return user.role === 'ADMIN';
  }

  if (user.role === 'ADMIN') {
    return true;
  }

  if (parsed.type === 'centre') {
    if (user.role !== 'CENTRE_OPERATOR') return false;
    return (
      user.centerId === parsed.id ||
      (ctx?.authorizedCenterIds?.includes(parsed.id) ?? false)
    );
  }

  if (parsed.type === 'shelter') {
    if (user.role !== 'SHELTER_OPERATOR') return false;
    return (
      user.shelterId === parsed.id ||
      (ctx?.authorizedShelterIds?.includes(parsed.id) ?? false)
    );
  }

  if (parsed.type === 'volunteer') {
    return user.role === 'VOLUNTEER' && user.userId === parsed.id;
  }

  return false;
}

/**
 * Validates that a persisted connection record is currently eligible to receive an event
 * in `room` (not expired, authorized for the room, and dispatcher-gated if required).
 */
export function isConnectionEligibleForRoom(
  connection: ConnectionRecord,
  room: RealtimeRoom,
  options?: { nowMs?: number; requireDispatcher?: boolean },
): boolean {
  const nowMs = options?.nowMs ?? Date.now();
  const expiresAtMs = Date.parse(connection.expiresAt);
  if (Number.isNaN(expiresAtMs) || expiresAtMs <= nowMs) {
    return false;
  }

  if (options?.requireDispatcher && !connection.isDispatcher) {
    return false;
  }

  if (!connection.authorizedRooms.includes(room)) {
    return false;
  }

  return canAccessRoom(
    {
      userId: connection.userId,
      role: connection.role,
      centerId: connection.centerId,
      shelterId: connection.shelterId,
    },
    room,
    {
      authorizedCenterIds: connection.centerId ? [connection.centerId] : [],
      authorizedShelterIds: connection.shelterId ? [connection.shelterId] : [],
    },
  );
}

/**
 * Server-side guard ensuring only authorized actors can publish to a room.
 */
export function assertCanPublishToRoom(
  actor: Pick<AuthenticatedUser, 'userId' | 'role' | 'centerId' | 'shelterId'>,
  room: RealtimeRoom,
  ctx?: ServerSideMembershipContext,
): void {
  if (!canAccessRoom(actor, room, ctx)) {
    throw ApiError.forbidden(`Not authorized to publish to room ${room}`);
  }
}
