import { randomUUID } from 'node:crypto';
import {
  ApiGatewayManagementApiClient,
  GoneException,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import { getEnv } from '../../config/env';
import type { RealtimeEvent, RealtimeRoom } from './realtime.types';
import { RealtimeRepository } from './realtime.repository';

export interface RealtimeGateway {
  post(connectionId: string, data: Uint8Array): Promise<void>;
}

export class RealtimeService {
  private readonly repo: RealtimeRepository;
  private gateway?: RealtimeGateway;

  constructor(
    repo = new RealtimeRepository(),
    private readonly endpoint = process.env.WEBSOCKET_MANAGEMENT_ENDPOINT,
    gateway?: RealtimeGateway,
  ) {
    this.repo = repo;
    this.gateway = gateway;
  }

  async emit<T extends Record<string, unknown>>(type: string, rooms: RealtimeRoom[], data: T): Promise<void> {
    if (!this.endpoint || !rooms.length) return;
    const event: RealtimeEvent<T> = {
      eventId: randomUUID(), timestamp: new Date().toISOString(), version: 1, type, data,
    };
    const connectionIds = [...new Set((await Promise.all(rooms.map((room) => this.repo.connectionIds(room)))).flat())];
    const gateway = this.getGateway();
    await Promise.all(connectionIds.map(async (connectionId) => {
      try {
        await gateway.post(connectionId, Buffer.from(JSON.stringify(event)));
      } catch (error) {
        if (error instanceof GoneException || (typeof error === 'object' && error !== null && 'name' in error && error.name === 'GoneException')) {
          await this.repo.disconnect(connectionId);
          return;
        }
        throw error;
      }
    }));
  }

  private getGateway(): RealtimeGateway {
    if (!this.gateway) {
      const client = new ApiGatewayManagementApiClient({ region: getEnv().AWS_REGION, endpoint: this.endpoint });
      this.gateway = {
        post: async (connectionId, data) => {
          await client.send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: data }));
        },
      };
    }
    return this.gateway;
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
