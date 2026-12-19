import { randomUUID } from 'node:crypto';
import {
  ApiGatewayManagementApiClient,
  GoneException,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import { getEnv } from '../../config/env';
import type { RealtimeEvent, RealtimeRoom } from './realtime.types';
import { RealtimeRepository } from './realtime.repository';

export class RealtimeService {
  private readonly repo: RealtimeRepository;
  private client?: ApiGatewayManagementApiClient;

  constructor(repo = new RealtimeRepository(), private readonly endpoint = process.env.WEBSOCKET_MANAGEMENT_ENDPOINT) {
    this.repo = repo;
  }

  async emit<T extends Record<string, unknown>>(type: string, rooms: RealtimeRoom[], data: T): Promise<void> {
    if (!this.endpoint || !rooms.length) return;
    const event: RealtimeEvent<T> = {
      eventId: randomUUID(), timestamp: new Date().toISOString(), version: 1, type, data,
    };
    const connectionIds = [...new Set((await Promise.all(rooms.map((room) => this.repo.connectionIds(room)))).flat())];
    const client = this.getClient();
    await Promise.all(connectionIds.map(async (connectionId) => {
      try {
        await client.send(new PostToConnectionCommand({
          ConnectionId: connectionId,
          Data: Buffer.from(JSON.stringify(event)),
        }));
      } catch (error) {
        if (error instanceof GoneException || (typeof error === 'object' && error !== null && 'name' in error && error.name === 'GoneException')) {
          await this.repo.disconnect(connectionId);
          return;
        }
        throw error;
      }
    }));
  }

  private getClient(): ApiGatewayManagementApiClient {
    if (!this.client) {
      this.client = new ApiGatewayManagementApiClient({ region: getEnv().AWS_REGION, endpoint: this.endpoint });
    }
    return this.client;
  }
}

let realtimeService: RealtimeService | undefined;

export function getRealtimeService(): RealtimeService {
  realtimeService ??= new RealtimeService();
  return realtimeService;
}

export function resetRealtimeService(): void {
  realtimeService = undefined;
}
