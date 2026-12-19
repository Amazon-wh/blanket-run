import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';
import { realtime, type RealtimeService } from '../modules/realtime/realtime.service';

export interface WebSocketApiEvent {
  requestContext: {
    routeKey: string;
    connectionId?: string;
    domainName?: string;
    stage?: string;
  };
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
  body?: string | null;
}

export function createWebSocketHandler(service: RealtimeService = realtime) {
  return async (event: WebSocketApiEvent): Promise<APIGatewayProxyStructuredResultV2> => {
    const { routeKey, connectionId } = event.requestContext;

    if (!connectionId) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Missing connectionId' }) };
    }

    try {
      if (routeKey === '$connect') {
        const record = await service.connect({
          connectionId,
          headers: event.headers,
          queryStringParameters: event.queryStringParameters ?? undefined,
        });
        return {
          statusCode: 200,
          body: JSON.stringify({
            event: 'connection.ready',
            connectionId: record.connectionId,
            rooms: record.authorizedRooms,
          }),
        };
      }

      if (routeKey === '$disconnect') {
        await service.disconnect(connectionId);
        return { statusCode: 200, body: JSON.stringify({ disconnected: true }) };
      }

      const response = await service.handleMessage({
        connectionId,
        rawBody: event.body,
      });
      return {
        statusCode: 200,
        body: JSON.stringify(response),
      };
    } catch (error) {
      if (error instanceof ApiError) {
        logger.warn('WebSocket request rejected', {
          routeKey,
          connectionId,
          statusCode: error.statusCode,
          code: error.code,
        });
        return {
          statusCode: error.statusCode,
          body: JSON.stringify({ error: error.code, message: error.message }),
        };
      }

      logger.error('Unhandled WebSocket error', {
        routeKey,
        connectionId,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
      return {
        statusCode: 500,
        body: JSON.stringify({ error: 'INTERNAL_ERROR', message: 'Internal server error' }),
      };
    }
  };
}

export const handler = createWebSocketHandler();
