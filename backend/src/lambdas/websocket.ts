import type { APIGatewayProxyResult } from 'aws-lambda';
import { getEnv } from '../config/env';
import { RealtimeRepository } from '../modules/realtime/realtime.repository';
import type { WebSocketEvent } from '../modules/realtime/realtime.types';
import type { TokenVerifier } from '../services/tokenVerifier';
import { CognitoTokenVerifier } from '../services/tokenVerifier';

const repository = new RealtimeRepository();
const verifier = new CognitoTokenVerifier();

export function createWebSocketHandler(
  connectionRepository: RealtimeRepository,
  tokenVerifier: TokenVerifier,
  allowedOrigins: () => string[] = () => getEnv().FRONTEND_ORIGINS,
): (event: WebSocketEvent) => Promise<APIGatewayProxyResult> {
  return async (event) => {
    const { routeKey, connectionId } = event.requestContext;
    if (routeKey === '$disconnect') {
      await connectionRepository.disconnect(connectionId);
      return { statusCode: 200, body: '' };
    }
    if (routeKey !== '$connect') return { statusCode: 200, body: '' };

    try {
      const token = event.queryStringParameters?.token;
      if (!token) return { statusCode: 401, body: 'Unauthorized' };
      const origin = event.headers?.origin ?? event.headers?.Origin;
      const origins = allowedOrigins();
      if (origin && !origins.includes('*') && !origins.includes(origin)) {
        return { statusCode: 403, body: 'Origin not allowed' };
      }
      let user;
      try {
        user = await tokenVerifier.verify(token);
      } catch {
        return { statusCode: 401, body: 'Unauthorized' };
      }
      let rooms;
      try {
        rooms = await connectionRepository.authorizedRooms(user);
      } catch {
        return { statusCode: 500, body: 'Unable to authorize realtime rooms' };
      }
      if (!rooms.length) return { statusCode: 403, body: 'No authorized realtime rooms' };
      try {
        await connectionRepository.connect({
          connectionId, rooms, connectedAt: new Date().toISOString(),
          ttl: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
        });
      } catch {
        return { statusCode: 500, body: 'Unable to establish realtime connection' };
      }
      return { statusCode: 200, body: '' };
    } catch {
      return { statusCode: 401, body: 'Unauthorized' };
    }
  };
}

export const handler = createWebSocketHandler(repository, verifier);
