import type { APIGatewayProxyResult } from 'aws-lambda';
import { getEnv } from '../config/env';
import { RealtimeRepository } from '../modules/realtime/realtime.repository';
import type { WebSocketEvent } from '../modules/realtime/realtime.types';
import { CognitoTokenVerifier } from '../services/tokenVerifier';

const repository = new RealtimeRepository();
const verifier = new CognitoTokenVerifier();

export async function handler(event: WebSocketEvent): Promise<APIGatewayProxyResult> {
  const { routeKey, connectionId } = event.requestContext;
  if (routeKey === '$disconnect') {
    await repository.disconnect(connectionId);
    return { statusCode: 200, body: '' };
  }
  if (routeKey !== '$connect') return { statusCode: 200, body: '' };

  try {
    const token = event.queryStringParameters?.token;
    if (!token) return { statusCode: 401, body: 'Unauthorized' };
    const origin = event.headers?.origin ?? event.headers?.Origin;
    const allowedOrigins = getEnv().FRONTEND_ORIGINS;
    if (origin && !allowedOrigins.includes('*') && !allowedOrigins.includes(origin)) {
      return { statusCode: 403, body: 'Origin not allowed' };
    }
    let user;
    try {
      user = await verifier.verify(token);
    } catch {
      return { statusCode: 401, body: 'Unauthorized' };
    }
    let rooms;
    try {
      rooms = await repository.authorizedRooms(user);
    } catch {
      return { statusCode: 500, body: 'Unable to authorize realtime rooms' };
    }
    if (!rooms.length) return { statusCode: 403, body: 'No authorized realtime rooms' };
    try {
      await repository.connect({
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
}
