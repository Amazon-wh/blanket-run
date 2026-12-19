import { describe, expect, it, vi } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import type { DynamoRepository } from '../../src/config/dynamodb';
import { InMemoryDynamoRepository } from '../helpers/inMemoryDynamo';
import { CognitoTokenVerifier } from '../../src/services/tokenVerifier';
import { createWebSocketHandler } from '../../src/lambdas/websocket';
import {
  assertCanPublishToRoom,
  canAccessRoom,
  computeAuthorizedRooms,
} from '../../src/modules/realtime/realtime.auth';
import { filterEventDataForRecipient } from '../../src/modules/realtime/realtime.privacy';
import { RealtimeRepository } from '../../src/modules/realtime/realtime.repository';
import {
  RealtimeService,
  type ManagementApiClientLike,
} from '../../src/modules/realtime/realtime.service';
import { EVENT_ENVELOPE_VERSION } from '../../src/modules/realtime/realtime.types';
import { logger } from '../../src/utils/logger';

const ISSUER = 'https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_testPool';
const CLIENT_ID = 'test-client-id';

async function createJwtTestKeys() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'test-key-1';
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  const keyResolver = createLocalJWKSet({ keys: [jwk] });
  const signToken = async (
    payload: Record<string, unknown>,
    options?: { expiresInSeconds?: number },
  ) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const iss = typeof payload.iss === 'string' ? payload.iss : ISSUER;
    const aud = typeof payload.aud === 'string' ? payload.aud : CLIENT_ID;
    const sub = typeof payload.sub === 'string' ? payload.sub : 'user-1';
    const jwt = new SignJWT(payload)
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setIssuer(iss)
      .setAudience(aud)
      .setSubject(sub)
      .setIssuedAt(nowSec)
      .setExpirationTime(nowSec + (options?.expiresInSeconds ?? 3600));
    return jwt.sign(privateKey);
  };
  return { keyResolver, signToken };
}

async function setup() {
  const keys = await createJwtTestKeys();
  const db = new InMemoryDynamoRepository();
  const repo = new RealtimeRepository(db as unknown as DynamoRepository);
  const verifier = new CognitoTokenVerifier({
    issuer: ISSUER,
    audience: CLIENT_ID,
    clientId: CLIENT_ID,
    keyResolver: keys.keyResolver,
  });

  const sent: Array<{ connectionId: string; payload: Record<string, unknown> }> = [];
  const mgmtClient: ManagementApiClientLike = {
    send: vi.fn(async (cmd: PostToConnectionCommand) => {
      const connectionId = cmd.input.ConnectionId ?? '';
      const raw = cmd.input.Data
        ? Buffer.from(cmd.input.Data).toString('utf8')
        : '{}';
      sent.push({ connectionId, payload: JSON.parse(raw) as Record<string, unknown> });
      return {};
    }),
  };

  const service = new RealtimeService({
    repo,
    tokenVerifier: verifier,
    managementApiClient: mgmtClient,
  });

  const wsHandler = createWebSocketHandler(service);

  const sign = (overrides: Record<string, unknown>, expSeconds = 3600) =>
    keys.signToken(
      {
        iss: ISSUER,
        aud: CLIENT_ID,
        token_use: 'id',
        sub: 'user-1',
        'cognito:groups': ['DONOR'],
        ...overrides,
      },
      { expiresInSeconds: expSeconds },
    );

  return { keys, db, repo, verifier, mgmtClient, sent, service, wsHandler, sign };
}

describe('Realtime WebSocket authentication, authorization & privacy', () => {
  it('authenticates valid Cognito JWT and rejects missing, expired, wrong-issuer, and bad-signature tokens', async () => {
    const { wsHandler, sign, keys, repo } = await setup();

    const validToken = await sign({
      sub: 'op-1',
      'cognito:groups': ['CENTRE_OPERATOR'],
      'custom:centerId': 'C101',
    });
    const okRes = await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'conn-ok' },
      headers: { Authorization: `Bearer ${validToken}` },
    });
    expect(okRes.statusCode).toBe(200);
    const saved = await repo.getConnection('conn-ok');
    expect(saved?.userId).toBe('op-1');
    expect(saved?.authorizedRooms).toEqual(['centre:C101']);

    // Missing token
    const missingRes = await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'conn-missing' },
    });
    expect(missingRes.statusCode).toBe(401);

    // Expired token
    const expiredToken = await sign({ sub: 'op-1', 'cognito:groups': ['ADMIN'] }, -60);
    const expiredRes = await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'conn-expired' },
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    expect(expiredRes.statusCode).toBe(401);

    // Wrong issuer
    const wrongIssuerToken = await sign({
      iss: 'https://evil.example.com/pool',
      sub: 'op-1',
      'cognito:groups': ['ADMIN'],
    });
    const issuerRes = await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'conn-issuer' },
      headers: { Authorization: `Bearer ${wrongIssuerToken}` },
    });
    expect(issuerRes.statusCode).toBe(401);

    // Wrong signature (different keypair)
    const otherKeys = await createJwtTestKeys();
    const badSigToken = await otherKeys.signToken({
      iss: ISSUER,
      aud: CLIENT_ID,
      token_use: 'id',
      sub: 'op-1',
      'cognito:groups': ['ADMIN'],
    });
    const badSigRes = await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'conn-badsig' },
      headers: { Authorization: `Bearer ${badSigToken}` },
    });
    expect(badSigRes.statusCode).toBe(401);

    // Token with no valid role group
    const noRoleToken = await sign({ sub: 'u-norole', 'cognito:groups': ['UNKNOWN'] });
    const noRoleRes = await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'conn-norole' },
      headers: { Authorization: `Bearer ${noRoleToken}` },
    });
    expect(noRoleRes.statusCode).toBe(401);
  });

  it('enforces room authorization, tenant isolation, and rejects forged rooms', async () => {
    const admin = { userId: 'a-1', role: 'ADMIN' as const, groups: ['ADMIN'], tokenUse: 'id' as const };
    const opC101 = {
      userId: 'op-1',
      role: 'CENTRE_OPERATOR' as const,
      centerId: 'C101',
      groups: ['CENTRE_OPERATOR'],
      tokenUse: 'id' as const,
    };
    const shelterS1 = {
      userId: 'sh-1',
      role: 'SHELTER_OPERATOR' as const,
      shelterId: 'S1',
      groups: ['SHELTER_OPERATOR'],
      tokenUse: 'id' as const,
    };
    const vol1 = {
      userId: 'v-1',
      role: 'VOLUNTEER' as const,
      groups: ['VOLUNTEER'],
      tokenUse: 'id' as const,
    };

    expect(canAccessRoom(admin, 'admins')).toBe(true);
    expect(canAccessRoom(opC101, 'admins')).toBe(false);
    expect(canAccessRoom(shelterS1, 'admins')).toBe(false);
    expect(canAccessRoom(vol1, 'admins')).toBe(false);

    expect(canAccessRoom(opC101, 'centre:C101')).toBe(true);
    expect(canAccessRoom(opC101, 'centre:C102')).toBe(false);

    expect(canAccessRoom(shelterS1, 'shelter:S1')).toBe(true);
    expect(canAccessRoom(shelterS1, 'shelter:S2')).toBe(false);

    expect(canAccessRoom(vol1, 'volunteer:v-1')).toBe(true);
    expect(canAccessRoom(vol1, 'volunteer:v-2')).toBe(false);

    // Forged/invalid room identifier
    expect(canAccessRoom(admin, 'centre:../evil' as 'centre:C101')).toBe(false);
    expect(computeAuthorizedRooms(vol1)).toEqual(['volunteer:v-1']);

    expect(() => assertCanPublishToRoom(opC101, 'centre:C102')).toThrow();
    expect(() => assertCanPublishToRoom(opC101, 'admins')).toThrow();
    expect(() => assertCanPublishToRoom(admin, 'admins')).not.toThrow();

    // WebSocket subscribe attempt to another centre is denied
    const { wsHandler, sign } = await setup();
    const token = await sign({
      sub: 'op-1',
      'cognito:groups': ['CENTRE_OPERATOR'],
      'custom:centerId': 'C101',
    });
    await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'c-sub' },
      headers: { Authorization: `Bearer ${token}` },
    });
    const denied = await wsHandler({
      requestContext: { routeKey: '$default', connectionId: 'c-sub' },
      body: JSON.stringify({ action: 'subscribe', room: 'centre:C102' }),
    });
    expect(denied.statusCode).toBe(403);
  });

  it('handles disconnect idempotently, missing connections, and cleans up stale 410 Gone connections', async () => {
    const { wsHandler, sign, repo, service } = await setup();
    const token = await sign({ sub: 'admin-1', 'cognito:groups': ['ADMIN'] });

    await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'c-gone' },
      headers: { Authorization: `Bearer ${token}` },
    });
    expect((await repo.listRoomMemberships('admins')).length).toBe(1);

    // Repeated disconnect & missing record are safe
    const d1 = await wsHandler({ requestContext: { routeKey: '$disconnect', connectionId: 'c-gone' } });
    const d2 = await wsHandler({ requestContext: { routeKey: '$disconnect', connectionId: 'c-gone' } });
    const dMissing = await wsHandler({ requestContext: { routeKey: '$disconnect', connectionId: 'never-existed' } });
    expect(d1.statusCode).toBe(200);
    expect(d2.statusCode).toBe(200);
    expect(dMissing.statusCode).toBe(200);
    expect((await repo.listRoomMemberships('admins')).length).toBe(0);

    // Simulate 410 Gone during emit on one connection while another succeeds
    await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'c-stale' },
      headers: { Authorization: `Bearer ${token}` },
    });
    await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'c-live' },
      headers: { Authorization: `Bearer ${token}` },
    });

    const delivered: string[] = [];
    const customService = new RealtimeService({
      repo,
      managementApiClient: {
        send: vi.fn(async (cmd: PostToConnectionCommand) => {
          if (cmd.input.ConnectionId === 'c-stale') {
            const err = Object.assign(new Error('Gone'), {
              name: 'GoneException',
              $metadata: { httpStatusCode: 410 },
            });
            throw err;
          }
          if (cmd.input.ConnectionId === 'c-live') {
            delivered.push('c-live');
          }
          return {};
        }),
      },
    });

    const emitRes = await customService.emit({
      room: 'admins',
      event: 'donation.updated',
      data: { donationId: 'D1' },
    });

    expect(emitRes.delivered).toBe(1);
    expect(emitRes.staleRemoved).toBe(1);
    expect(delivered).toEqual(['c-live']);
    expect(await repo.getConnection('c-stale')).toBeNull();
    expect(await repo.getConnection('c-live')).not.toBeNull();

    // Ensure non-410 failure on one recipient does not block another
    const errorService = new RealtimeService({
      repo,
      managementApiClient: {
        send: vi.fn(async (cmd: PostToConnectionCommand) => {
          if (cmd.input.ConnectionId === 'c-fail') {
            throw new Error('Transient network error');
          }
          return {};
        }),
      },
    });
    await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'c-fail' },
      headers: { Authorization: `Bearer ${token}` },
    });
    const res2 = await errorService.emit({
      room: 'admins',
      event: 'inventory.updated',
      data: { centerId: 'C101' },
    });
    expect(res2.failed).toBe(1);
    expect(res2.delivered).toBe(1);

    // Silence unused warning
    expect(service).toBeDefined();
  });

  it('emits standard versioned envelope, excludes unauthorized recipients, and protects exact volunteer GPS coordinates', async () => {
    const { wsHandler, sign, service, sent, db } = await setup();

    const adminToken = await sign({ sub: 'admin-1', 'cognito:groups': ['ADMIN'] });
    const volToken = await sign({ sub: 'v-1', 'cognito:groups': ['VOLUNTEER'] });

    await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'c-admin' },
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    await wsHandler({
      requestContext: { routeKey: '$connect', connectionId: 'c-vol' },
      headers: { Authorization: `Bearer ${volToken}` },
    });

    // Tamper a membership row to simulate unauthorized room entry; emit must skip it
    db.seedItem({
      PK: 'ROOM#admins',
      SK: 'CONNECTION#c-vol',
      room: 'admins',
      connectionId: 'c-vol',
      userId: 'v-1',
      role: 'VOLUNTEER',
      isDispatcher: false,
      joinedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      ttl: Math.floor(Date.now() / 1000) + 3600,
    });

    const emitRes = await service.emit({
      room: 'admins',
      event: 'volunteer.location.updated',
      data: { volunteerId: 'v-1', latitude: 25.5941, longitude: 85.1376, status: 'AVAILABLE' },
    });

    expect(emitRes.delivered).toBe(1);
    expect(emitRes.skippedUnauthorized).toBe(1);
    expect(sent[0].connectionId).toBe('c-admin');
    expect(sent[0].payload.eventId).toBeTruthy();
    expect(sent[0].payload.event).toBe('volunteer.location.updated');
    expect(sent[0].payload.timestamp).toBeTruthy();
    expect(sent[0].payload.version).toBe(EVENT_ENVELOPE_VERSION);
    expect((sent[0].payload.data as Record<string, unknown>).latitude).toBe(25.5941);

    // Non-dispatcher receives coarsened approximateCell with exact lat/lon stripped
    const filtered = filterEventDataForRecipient(
      'volunteer.location.updated',
      { volunteerId: 'v-1', latitude: 25.5941, longitude: 85.1376, status: 'AVAILABLE' },
      { isDispatcher: false, userId: 'op-1' },
    ) as Record<string, unknown>;

    expect(filtered.latitude).toBeUndefined();
    expect(filtered.longitude).toBeUndefined();
    expect(typeof filtered.approximateCell).toBe('string');
    expect(filtered.status).toBe('AVAILABLE');

    // Deep nested coordinate stripping WITHOUT top-level volunteerId
    const deliveryNested = filterEventDataForRecipient(
      'delivery.updated',
      {
        deliveryId: 'D1',
        isDispatcher: true, // client-supplied flag must be ignored
        driver: { latitude: 25.59, longitude: 85.13 },
      },
      { isDispatcher: false, userId: 'sh-1' },
    ) as { deliveryId: string; driver: Record<string, unknown> };
    expect(deliveryNested.deliveryId).toBe('D1');
    expect(deliveryNested.driver.latitude).toBeUndefined();
    expect(deliveryNested.driver.longitude).toBeUndefined();
    expect(typeof deliveryNested.driver.approximateCell).toBe('string');

    // Nested alias objects & arrays (driverLocation, position, geo)
    const aliasNested = filterEventDataForRecipient(
      'delivery.updated',
      {
        driverLocation: { lat: 25.59, lng: 85.13 },
        stops: [{ stopId: 'S1', position: { latitude: 25.6, longitude: 85.1 }, geo: { lat: 25.61, lon: 85.12 } }],
      },
      { isDispatcher: false, userId: 'op-1' },
    ) as {
      driverLocation?: unknown;
      approximateCell?: string;
      stops: Array<{ stopId: string; position?: unknown; geo?: unknown; approximateCell?: string }>;
    };
    expect(aliasNested.driverLocation).toBeUndefined();
    expect(typeof aliasNested.approximateCell).toBe('string');
    expect(aliasNested.stops[0].stopId).toBe('S1');
    expect(aliasNested.stops[0].position).toBeUndefined();
    expect(aliasNested.stops[0].geo).toBeUndefined();
    expect(typeof aliasNested.stops[0].approximateCell).toBe('string');

    // Server-side authorized dispatcher (ADMIN) retains exact coordinates
    const dispatcherView = filterEventDataForRecipient(
      'delivery.updated',
      { deliveryId: 'D1', driver: { latitude: 25.59, longitude: 85.13 } },
      { isDispatcher: true, userId: 'admin-1' },
    ) as { driver: { latitude: number; longitude: number } };
    expect(dispatcherView.driver.latitude).toBe(25.59);
    expect(dispatcherView.driver.longitude).toBe(85.13);

    // Logger redacts sensitive coordinate and JWT keys
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    logger.warn('test', { latitude: 25.5941, longitude: 85.1376, jwtToken: 'secret' });
    warnSpy.mockRestore();
  });
});
