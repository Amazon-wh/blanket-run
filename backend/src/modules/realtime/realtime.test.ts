import { describe, expect, it, vi } from 'vitest';
import { RealtimeRepository } from './realtime.repository';
import { RealtimeService, type RealtimeGateway } from './realtime.service';
import type { ConnectionRecord } from './realtime.repository';
import type { RealtimeRoom, WebSocketEvent } from './realtime.types';
import { createWebSocketHandler } from '../../lambdas/websocket';

describe('RealtimeRepository', () => {
  it('stores connection metadata and all room memberships atomically with TTL', async () => {
    const transactWrite = vi.fn().mockResolvedValue(undefined);
    const db = { getTableName: () => 'table', transactWrite };
    const repo = new RealtimeRepository(db as never);
    const record: ConnectionRecord = {
      connectionId: 'conn-1', rooms: ['admins', 'volunteer:vol-1'],
      connectedAt: '2026-01-01T00:00:00.000Z', ttl: 1_800_000_000,
    };

    await repo.connect(record);

    const [writes] = transactWrite.mock.calls[0];
    expect(writes).toHaveLength(3);
    expect(writes[0].Put.Item).toMatchObject({ PK: 'CONNECTION#conn-1', SK: 'META', ...record });
    expect(writes.slice(1).map((item: { Put: { Item: Record<string, unknown> } }) => item.Put.Item))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ PK: 'ROOM#admins', SK: 'CONNECTION#conn-1', ttl: record.ttl }),
        expect.objectContaining({ PK: 'ROOM#volunteer:vol-1', SK: 'CONNECTION#conn-1', ttl: record.ttl }),
      ]));
  });

  it('resolves rooms only from authenticated role and active operator assignments', async () => {
    const db = {
      queryItems: vi.fn(async ({ ExpressionAttributeValues }: { ExpressionAttributeValues: Record<string, string> }) => ({
        items: ExpressionAttributeValues[':pk'] === 'CENTER#ACTIVE'
          ? [
              { centerId: 'c1', operatorUserIds: ['operator-1'] },
              { centerId: 'c2', operatorUserId: 'operator-1' },
              { centerId: 'c3', operatorUserIds: ['someone-else'] },
            ]
          : [
              { shelterId: 's1', operatorUserId: 'operator-1' },
              { shelterId: 's2', operatorUserId: 'someone-else' },
            ],
      })),
    };
    const repo = new RealtimeRepository(db as never);
    const base = { userId: 'operator-1', groups: [], tokenUse: 'id' as const };

    await expect(repo.authorizedRooms({ ...base, role: 'ADMIN' })).resolves.toEqual(['admins']);
    await expect(repo.authorizedRooms({ ...base, role: 'VOLUNTEER' })).resolves.toEqual(['volunteer:operator-1']);
    await expect(repo.authorizedRooms({ ...base, role: 'CENTRE_OPERATOR' })).resolves.toEqual(['centre:c1', 'centre:c2']);
    await expect(repo.authorizedRooms({ ...base, role: 'SHELTER_OPERATOR' })).resolves.toEqual(['shelter:s1']);
    await expect(repo.authorizedRooms({ ...base, role: 'DONOR' })).resolves.toEqual([]);
  });
});

describe('WebSocket connection handler', () => {
  const user = { userId: 'admin-1', role: 'ADMIN' as const, groups: ['ADMIN'], tokenUse: 'id' as const };
  const event = (routeKey: string, token?: string, origin = 'https://app.example') => ({
    requestContext: { routeKey, connectionId: 'conn-1', domainName: 'ws.example', stage: 'dev' },
    queryStringParameters: token ? { token } : {}, headers: { origin },
  }) as WebSocketEvent;

  it('requires a valid token, rejects disallowed origins, and stores authorized rooms', async () => {
    const repo = {
      authorizedRooms: vi.fn().mockResolvedValue(['admins']),
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn().mockResolvedValue(undefined),
    };
    const verifier = { verify: vi.fn().mockResolvedValue(user) };
    const handler = createWebSocketHandler(repo as never, verifier, () => ['https://app.example']);

    await expect(handler(event('$connect'))).resolves.toMatchObject({ statusCode: 401 });
    await expect(handler(event('$connect', 'signed-token', 'https://not-allowed.example')))
      .resolves.toMatchObject({ statusCode: 403 });
    await expect(handler(event('$connect', 'signed-token'))).resolves.toMatchObject({ statusCode: 200 });
    expect(repo.connect).toHaveBeenCalledWith(expect.objectContaining({ connectionId: 'conn-1', rooms: ['admins'] }));
  });

  it('cleans up membership on disconnect', async () => {
    const repo = { disconnect: vi.fn().mockResolvedValue(undefined) };
    const handler = createWebSocketHandler(repo as never, { verify: vi.fn() }, () => ['*']);
    await expect(handler(event('$disconnect'))).resolves.toMatchObject({ statusCode: 200 });
    expect(repo.disconnect).toHaveBeenCalledWith('conn-1');
  });
});

describe('RealtimeService', () => {
  it('adds event metadata, deduplicates room recipients, and removes 410 Gone connections', async () => {
    const rooms: Record<string, string[]> = {
      admins: ['conn-1', 'stale'],
      'shelter:s1': ['conn-1', 'conn-2'],
    };
    const repo = {
      connectionIds: vi.fn(async (room: RealtimeRoom) => rooms[room] ?? []),
      disconnect: vi.fn().mockResolvedValue(undefined),
    };
    const sent: Array<{ connectionId: string; event: Record<string, unknown> }> = [];
    const gateway: RealtimeGateway = {
      post: vi.fn(async (connectionId, bytes) => {
        if (connectionId === 'stale') throw Object.assign(new Error('Gone'), { name: 'GoneException' });
        sent.push({ connectionId, event: JSON.parse(Buffer.from(bytes).toString('utf8')) as Record<string, unknown> });
      }),
    };
    const service = new RealtimeService(repo as never, 'https://ws.example/dev', gateway);

    await service.emit('delivery.status', ['admins', 'shelter:s1'], { deliveryId: 'd1', status: 'IN_TRANSIT' });

    expect(sent.map(({ connectionId }) => connectionId).sort()).toEqual(['conn-1', 'conn-2']);
    expect(sent[0].event).toMatchObject({
      eventId: expect.any(String), timestamp: expect.any(String), version: 1,
      type: 'delivery.status', data: { deliveryId: 'd1', status: 'IN_TRANSIT' },
    });
    expect(Date.parse(String(sent[0].event.timestamp))).not.toBeNaN();
    expect(repo.disconnect).toHaveBeenCalledWith('stale');
  });
});
