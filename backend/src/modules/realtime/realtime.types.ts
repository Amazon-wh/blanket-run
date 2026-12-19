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
