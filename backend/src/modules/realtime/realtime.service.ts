import { randomUUID } from 'node:crypto';
import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import { getEnv } from '../../config/env';
import {
  getDefaultTokenVerifier,
  type TokenVerifier,
} from '../../services/tokenVerifier';
import type { AuthenticatedUser } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import { logger } from '../../utils/logger';
import {
  canAccessRoom,
  computeAuthorizedRooms,
  isConnectionEligibleForRoom,
  isDispatcherRole,
  parseRoom,
  type ServerSideMembershipContext,
} from './realtime.auth';
import { filterEventDataForRecipient } from './realtime.privacy';
import { RealtimeRepository } from './realtime.repository';
import { emitPayloadSchema, wsClientMessageSchema } from './realtime.schemas';
import {
  DEFAULT_CONNECTION_TTL_SECONDS,
  EVENT_ENVELOPE_VERSION,
  type ConnectionRecord,
  type EmitEventInput,
  type EmitResult,
  type RealtimeEventEnvelope,
  type RealtimeRoom,
  type RoomMembershipRecord,
} from './realtime.types';

export interface ManagementApiClientLike {
  send(command: PostToConnectionCommand): Promise<unknown>;
}

export interface RealtimeServiceOptions {
  repo?: RealtimeRepository;
  tokenVerifier?: TokenVerifier;
  managementApiClient?: ManagementApiClientLike;
  connectionTtlSeconds?: number;
  resolveMembershipContext?: (user: AuthenticatedUser) => Promise<ServerSideMembershipContext>;
}

function isGoneError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const maybe = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
    statusCode?: number;
  };
  return (
    maybe.name === 'GoneException' ||
    maybe.$metadata?.httpStatusCode === 410 ||
    maybe.statusCode === 410
  );
}

function extractBearerToken(input: {
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined>;
}): string | null {
  const headers = input.headers ?? {};
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'authorization' && v) {
      const parts = v.trim().split(/\s+/);
      if (parts.length === 2 && parts[0].toLowerCase() === 'bearer' && parts[1]) {
        return parts[1];
      }
    }
  }
  const queryToken = input.queryStringParameters?.token;
  if (queryToken && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

export function createEventEnvelope<T>(
  event: string,
  data: T,
  options?: { eventId?: string; timestamp?: string; version?: number },
): RealtimeEventEnvelope<T> {
  return {
    eventId: options?.eventId ?? randomUUID(),
    event,
    timestamp: options?.timestamp ?? new Date().toISOString(),
    version: options?.version ?? EVENT_ENVELOPE_VERSION,
    data,
  };
}

export class RealtimeService {
  private readonly repo: RealtimeRepository;
  private readonly tokenVerifier?: TokenVerifier;
  private readonly managementApiClient?: ManagementApiClientLike;
  private readonly connectionTtlSeconds: number;
  private readonly resolveMembershipContext?: (
    user: AuthenticatedUser,
  ) => Promise<ServerSideMembershipContext>;

  constructor(options?: RealtimeServiceOptions) {
    this.repo = options?.repo ?? new RealtimeRepository();
    this.tokenVerifier = options?.tokenVerifier;
    this.managementApiClient = options?.managementApiClient;
    this.connectionTtlSeconds = options?.connectionTtlSeconds ?? DEFAULT_CONNECTION_TTL_SECONDS;
    this.resolveMembershipContext = options?.resolveMembershipContext;
  }

  private getManagementClient(): ManagementApiClientLike {
    if (this.managementApiClient) {
      return this.managementApiClient;
    }
    const env = getEnv();
    if (!env.WEBSOCKET_MANAGEMENT_ENDPOINT) {
      throw ApiError.serviceUnavailable('WebSocket management endpoint is not configured');
    }
    return new ApiGatewayManagementApiClient({
      region: env.AWS_REGION,
      endpoint: env.WEBSOCKET_MANAGEMENT_ENDPOINT,
    });
  }

  async connect(input: {
    connectionId: string;
    headers?: Record<string, string | undefined>;
    queryStringParameters?: Record<string, string | undefined>;
  }): Promise<ConnectionRecord> {
    if (!input.connectionId || !input.connectionId.trim()) {
      throw ApiError.badRequest('Missing WebSocket connectionId');
    }

    const token = extractBearerToken(input);
    if (!token) {
      throw ApiError.unauthorized('Missing authentication token for WebSocket connection');
    }

    const verifier = this.tokenVerifier ?? getDefaultTokenVerifier();
    const user = await verifier.verify(token);

    const ctx = this.resolveMembershipContext
      ? await this.resolveMembershipContext(user)
      : undefined;
    const authorizedRooms = computeAuthorizedRooms(user, ctx);

    const now = new Date();
    const expiresAtDate = new Date(now.getTime() + this.connectionTtlSeconds * 1000);
    const ttl = Math.floor(expiresAtDate.getTime() / 1000);

    const connection: ConnectionRecord = {
      connectionId: input.connectionId,
      userId: user.userId,
      role: user.role,
      ...(user.centerId ? { centerId: user.centerId } : {}),
      ...(user.shelterId ? { shelterId: user.shelterId } : {}),
      ...(user.role === 'VOLUNTEER' ? { volunteerId: user.userId } : {}),
      authorizedRooms,
      isDispatcher: isDispatcherRole(user),
      connectedAt: now.toISOString(),
      expiresAt: expiresAtDate.toISOString(),
      ttl,
    };

    const memberships: RoomMembershipRecord[] = authorizedRooms.map((room) => ({
      room,
      connectionId: connection.connectionId,
      userId: connection.userId,
      role: connection.role,
      isDispatcher: connection.isDispatcher,
      joinedAt: connection.connectedAt,
      expiresAt: connection.expiresAt,
      ttl,
    }));

    await this.repo.saveConnectionWithRooms(connection, memberships);

    logger.info('WebSocket connection registered', {
      connectionId: connection.connectionId,
      userId: connection.userId,
      role: connection.role,
      roomCount: authorizedRooms.length,
    });

    return connection;
  }

  async disconnect(connectionId: string): Promise<void> {
    if (!connectionId || !connectionId.trim()) {
      return;
    }
    await this.repo.deleteConnectionAndMemberships(connectionId);
    logger.info('WebSocket connection disconnected', { connectionId });
  }

  async handleMessage(input: {
    connectionId: string;
    rawBody?: string | null;
  }): Promise<{ ok: boolean; event?: string; room?: RealtimeRoom; error?: string }> {
    const connection = await this.repo.getConnection(input.connectionId);
    if (!connection) {
      throw ApiError.unauthorized('WebSocket connection is not registered');
    }

    const nowMs = Date.now();
    if (Date.parse(connection.expiresAt) <= nowMs) {
      await this.repo.deleteConnectionAndMemberships(input.connectionId);
      throw ApiError.unauthorized('WebSocket connection has expired');
    }

    let parsedJson: unknown;
    try {
      parsedJson = input.rawBody ? JSON.parse(input.rawBody) : {};
    } catch {
      throw ApiError.badRequest('Malformed WebSocket message payload');
    }

    const parsedMsg = wsClientMessageSchema.safeParse(parsedJson);
    if (!parsedMsg.success) {
      throw ApiError.badRequest('Invalid WebSocket action payload');
    }

    const msg = parsedMsg.data;
    if (msg.action === 'ping') {
      return { ok: true, event: 'pong' };
    }

    const room = msg.room as RealtimeRoom;
    parseRoom(room);

    if (msg.action === 'subscribe') {
      const authorized = canAccessRoom(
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

      if (!authorized) {
        throw ApiError.forbidden(`Not authorized to subscribe to room ${room}`);
      }

      const membership: RoomMembershipRecord = {
        room,
        connectionId: connection.connectionId,
        userId: connection.userId,
        role: connection.role,
        isDispatcher: connection.isDispatcher,
        joinedAt: new Date().toISOString(),
        expiresAt: connection.expiresAt,
        ttl: connection.ttl,
      };
      await this.repo.addRoomMembership(connection, membership);
      return { ok: true, event: 'room.subscribed', room };
    }

    await this.repo.removeRoomMembership(room, connection.connectionId);
    return { ok: true, event: 'room.unsubscribed', room };
  }

  async emit<T = unknown>(input: EmitEventInput<T>): Promise<EmitResult> {
    const validated = emitPayloadSchema.safeParse(input);
    if (!validated.success) {
      throw ApiError.badRequest('Invalid realtime emit payload', validated.error.issues);
    }

    const room = validated.data.room as RealtimeRoom;
    const eventName = validated.data.event;
    const eventId = validated.data.eventId ?? randomUUID();
    const timestamp = validated.data.timestamp ?? new Date().toISOString();
    const version = validated.data.version ?? EVENT_ENVELOPE_VERSION;
    const requireDispatcher = validated.data.requireDispatcher ?? false;
    const protectVolunteerLocation = validated.data.protectVolunteerLocation ?? true;

    const memberships = await this.repo.listRoomMemberships(room);
    const result: EmitResult = {
      eventId,
      room,
      event: eventName,
      attempted: 0,
      delivered: 0,
      staleRemoved: 0,
      skippedUnauthorized: 0,
      failed: 0,
    };

    if (memberships.length === 0) {
      return result;
    }

    const mgmtClient = this.getManagementClient();
    const nowMs = Date.now();

    for (const membership of memberships) {
      const connection = await this.repo.getConnection(membership.connectionId);
      if (!connection) {
        await this.repo.removeRoomMembership(room, membership.connectionId);
        result.staleRemoved += 1;
        continue;
      }

      if (
        !isConnectionEligibleForRoom(connection, room, {
          nowMs,
          requireDispatcher,
        })
      ) {
        result.skippedUnauthorized += 1;
        continue;
      }

      const filteredData = filterEventDataForRecipient(
        eventName,
        input.data,
        { isDispatcher: connection.isDispatcher, userId: connection.userId },
        protectVolunteerLocation,
      );

      const envelope = createEventEnvelope(eventName, filteredData, {
        eventId,
        timestamp,
        version,
      });

      result.attempted += 1;
      try {
        await mgmtClient.send(
          new PostToConnectionCommand({
            ConnectionId: connection.connectionId,
            Data: Buffer.from(JSON.stringify(envelope), 'utf8'),
          }),
        );
        result.delivered += 1;
      } catch (error) {
        if (isGoneError(error)) {
          await this.repo.deleteConnectionAndMemberships(connection.connectionId, [room]);
          result.staleRemoved += 1;
          logger.info('Removed stale WebSocket connection after 410 Gone', {
            connectionId: connection.connectionId,
            room,
            eventId,
          });
        } else {
          result.failed += 1;
          logger.error('Failed to deliver realtime event to connection', {
            connectionId: connection.connectionId,
            room,
            event: eventName,
            eventId,
            errorName: error instanceof Error ? error.name : 'UnknownError',
          });
        }
      }
    }

    return result;
  }
}

export const realtime = new RealtimeService();
