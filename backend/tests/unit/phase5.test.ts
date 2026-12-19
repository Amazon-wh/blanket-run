import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DynamoRepository } from '../../src/config/dynamodb';
import { resetEnvCache } from '../../src/config/env';
import { createApp } from '../../src/app';
import {
  DynamoRateLimiter,
  classifyRateLimitCategory,
  hashRateLimitIdentifier,
} from '../../src/middleware/rateLimit';
import { logger } from '../../src/utils/logger';
import { runWithRequestContext } from '../../src/utils/requestContext';
import { InMemoryDynamoRepository } from '../helpers/inMemoryDynamo';

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.LOG_LEVEL;
  resetEnvCache();
});

describe('Phase 5 — Structured Logging & Request Context', () => {
  it('emits structured JSON with propagated request context and redacts sensitive fields', () => {
    process.env.LOG_LEVEL = 'info';
    resetEnvCache();

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    runWithRequestContext(
      {
        awsRequestId: 'aws-req-123',
        requestId: 'apigw-req-456',
        route: '/api/v1/donations',
        method: 'POST',
      },
      () => {
        logger.info('Request processed', {
          authorization: 'Bearer secret-jwt',
          idToken: 'eyJ.abc.def',
          apiKey: 'top-secret',
          latitude: 25.5941,
          longitude: 85.1376,
          statusCode: 201,
        });
        logger.error('Failure occurred', {
          error: new Error('Something broke'),
        });
      },
    );

    expect(logSpy).toHaveBeenCalledTimes(1);
    const infoEntry = JSON.parse(String(logSpy.mock.calls[0][0])) as Record<string, unknown>;
    expect(infoEntry.timestamp).toBeTruthy();
    expect(infoEntry.level).toBe('INFO');
    expect(infoEntry.service).toBe('blanket-run-backend');
    expect(infoEntry.environment).toBeTruthy();
    expect(infoEntry.awsRequestId).toBe('aws-req-123');
    expect(infoEntry.requestId).toBe('apigw-req-456');
    expect(infoEntry.route).toBe('/api/v1/donations');
    expect(infoEntry.method).toBe('POST');

    const meta = infoEntry.meta as Record<string, unknown>;
    expect(meta.authorization).toBe('[REDACTED]');
    expect(meta.idToken).toBe('[REDACTED]');
    expect(meta.apiKey).toBe('[REDACTED]');
    expect(meta.latitude).toBe('[REDACTED]');
    expect(meta.longitude).toBe('[REDACTED]');
    expect(meta.statusCode).toBe(201);

    const errEntry = JSON.parse(String(errSpy.mock.calls[0][0])) as Record<string, unknown>;
    expect(errEntry.level).toBe('ERROR');
    expect((errEntry.meta as { error: { name: string; stack?: string } }).error.name).toBe('Error');
    expect((errEntry.meta as { error: { name: string; stack?: string } }).error.stack).toBeTruthy();
  });
});

describe('Phase 5 — Health Liveness & Readiness', () => {
  const fakeVerifier = {
    verify: async () => ({
      userId: 'u-1',
      role: 'ADMIN' as const,
      groups: ['ADMIN'],
      tokenUse: 'id' as const,
    }),
  };

  it('returns 200 on liveness without calling readiness dependency check', async () => {
    const checkReadiness = vi.fn(async () => {});
    const app = createApp({ tokenVerifier: fakeVerifier, checkReadiness });

    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.service).toBe('blanket-run-backend');
    expect(checkReadiness).not.toHaveBeenCalled();
  });

  it('returns 200 when readiness succeeds, 503 when unhealthy, and 503 on timeout without leaking details', async () => {
    const healthyApp = createApp({
      tokenVerifier: fakeVerifier,
      checkReadiness: async () => {},
      readinessTimeoutMs: 200,
    });
    const okRes = await request(healthyApp)
      .get('/api/v1/health/ready')
      .set('Authorization', 'Bearer valid');
    expect(okRes.status).toBe(200);
    expect(okRes.body.status).toBe('ok');

    const unhealthyApp = createApp({
      tokenVerifier: fakeVerifier,
      checkReadiness: async () => {
        throw new Error('Secret table ARN error');
      },
      readinessTimeoutMs: 200,
    });
    const failRes = await request(unhealthyApp)
      .get('/api/v1/health/ready')
      .set('Authorization', 'Bearer valid');
    expect(failRes.status).toBe(503);
    expect(failRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(failRes.body)).not.toContain('Secret table ARN');

    const timeoutApp = createApp({
      tokenVerifier: fakeVerifier,
      checkReadiness: () => new Promise((resolve) => setTimeout(resolve, 250)),
      readinessTimeoutMs: 40,
    });
    const toRes = await request(timeoutApp)
      .get('/api/v1/health/ready')
      .set('Authorization', 'Bearer valid');
    expect(toRes.status).toBe(503);
    expect(toRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });
});

describe('Phase 5 — DynamoDB-Backed Distributed Rate Limiting', () => {
  it('classifies categories and hashes identifiers without storing raw PII', () => {
    expect(classifyRateLimitCategory('GET', '/auth/me')).toBe('auth');
    expect(classifyRateLimitCategory('POST', '/donations/upload-url')).toBe('expensive');
    expect(classifyRateLimitCategory('GET', '/nearby')).toBe('expensive');
    expect(classifyRateLimitCategory('POST', '/bundles')).toBe('writes');
    expect(classifyRateLimitCategory('GET', '/centres')).toBe('general');

    const hashed = hashRateLimitIdentifier('user:donor-secret-id');
    expect(hashed).not.toContain('donor-secret-id');
    expect(hashed.length).toBe(24);
  });

  it('enforces limits across concurrent Lambda instances, resets on window expiry, and fails closed on DDB errors', async () => {
    let nowMs = Date.parse('2026-12-19T12:00:00.000Z');
    const sharedDb = new InMemoryDynamoRepository();
    const repo = sharedDb as unknown as DynamoRepository;

    // Two separate limiter instances simulating two concurrent Lambda execution environments
    const limiterInstanceA = new DynamoRateLimiter({
      repository: repo,
      limits: { general: { limit: 3, windowSeconds: 60 } },
      nowFn: () => nowMs,
    });
    const limiterInstanceB = new DynamoRateLimiter({
      repository: repo,
      limits: { general: { limit: 3, windowSeconds: 60 } },
      nowFn: () => nowMs,
    });

    // Concurrent requests across instances allow exactly 3 of 5
    const results = await Promise.all([
      limiterInstanceA.consume('general', 'user:u1'),
      limiterInstanceB.consume('general', 'user:u1'),
      limiterInstanceA.consume('general', 'user:u1'),
      limiterInstanceB.consume('general', 'user:u1'),
      limiterInstanceA.consume('general', 'user:u1'),
    ]);
    expect(results.filter((r) => r.allowed).length).toBe(3);
    expect(results.filter((r) => !r.allowed).length).toBe(2);

    // Next window resets cleanly without waiting for DynamoDB TTL deletion
    nowMs += 60_000;
    const nextWindow = await limiterInstanceB.consume('general', 'user:u1');
    expect(nextWindow.allowed).toBe(true);
    expect(nextWindow.remaining).toBe(2);

    // Express middleware returns 429 + Retry-After and skips /health
    const fakeVerifier = {
      verify: async () => ({
        userId: 'u-1',
        role: 'DONOR' as const,
        groups: ['DONOR'],
        tokenUse: 'id' as const,
      }),
    };
    const strictLimiter = new DynamoRateLimiter({
      repository: repo,
      limits: { auth: { limit: 1, windowSeconds: 60 } },
      nowFn: () => nowMs,
    });
    const app = createApp({
      tokenVerifier: fakeVerifier,
      enableRateLimit: true,
      rateLimiter: strictLimiter,
    });

    const first = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer ok');
    expect(first.status).toBe(200);
    expect(first.headers['x-ratelimit-limit']).toBe('1');

    const second = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer ok');
    expect(second.status).toBe(429);
    expect(second.headers['retry-after']).toBeDefined();
    expect(second.body.error.code).toBe('RATE_LIMITED');

    // Liveness probe still succeeds even when rate limiter is enabled
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);

    // DynamoDB error fails closed with 503 instead of allowing unlimited requests
    const brokenSpy = vi
      .spyOn(repo, 'updateItem')
      .mockRejectedValueOnce(new Error('DynamoDB outage'));
    const brokenRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer ok');
    expect(brokenRes.status).toBe(503);
    expect(brokenRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
    brokenSpy.mockRestore();
  });

  it('isolates authenticated users sharing the same IP, ignores spoofed user IDs when unauthenticated, and rate-limits /health/ready while keeping /health exempt', async () => {
    const sharedDb = new InMemoryDynamoRepository();
    const repo = sharedDb as unknown as DynamoRepository;
    const nowMs = Date.parse('2026-12-19T12:00:00.000Z');
    const limiter = new DynamoRateLimiter({
      repository: repo,
      limits: {
        auth: { limit: 1, windowSeconds: 60 },
        expensive: { limit: 1, windowSeconds: 60 },
      },
      nowFn: () => nowMs,
    });

    const tokenVerifier = {
      verify: async (token: string) => {
        if (token === 'token-a') {
          return {
            userId: 'user-a',
            role: 'DONOR' as const,
            groups: ['DONOR'],
            tokenUse: 'id' as const,
          };
        }
        if (token === 'token-b') {
          return {
            userId: 'user-b',
            role: 'DONOR' as const,
            groups: ['DONOR'],
            tokenUse: 'id' as const,
          };
        }
        throw new Error('Invalid token');
      },
    };

    const app = createApp({
      tokenVerifier,
      enableRateLimit: true,
      rateLimiter: limiter,
      checkReadiness: async () => {},
    });

    // Shared NAT IP: exhausting User A does NOT affect User B
    const a1 = await request(app)
      .get('/api/v1/auth/me')
      .set('X-Forwarded-For', '203.0.113.10')
      .set('Authorization', 'Bearer token-a');
    expect(a1.status).toBe(200);

    const a2 = await request(app)
      .get('/api/v1/auth/me')
      .set('X-Forwarded-For', '203.0.113.10')
      .set('Authorization', 'Bearer token-a');
    expect(a2.status).toBe(429);

    const b1 = await request(app)
      .get('/api/v1/auth/me')
      .set('X-Forwarded-For', '203.0.113.10')
      .set('Authorization', 'Bearer token-b');
    expect(b1.status).toBe(200);

    // Unauthenticated requests cannot spoof X-User-Id or ?userId= to bypass IP-based limit
    const unauth1 = await request(app)
      .get('/api/v1/auth/me?userId=spoof-1')
      .set('X-Forwarded-For', '198.51.100.7')
      .set('X-User-Id', 'spoof-1');
    expect(unauth1.status).toBe(401);

    const unauth2 = await request(app)
      .get('/api/v1/auth/me?userId=spoof-2')
      .set('X-Forwarded-For', '198.51.100.7')
      .set('X-User-Id', 'spoof-2');
    expect(unauth2.status).toBe(429);

    // /health/ready IS rate-limited (expensive category, limit=1)
    const ready1 = await request(app)
      .get('/api/v1/health/ready')
      .set('X-Forwarded-For', '203.0.113.10')
      .set('Authorization', 'Bearer token-a');
    expect(ready1.status).toBe(200);

    const ready2 = await request(app)
      .get('/api/v1/health/ready')
      .set('X-Forwarded-For', '203.0.113.10')
      .set('Authorization', 'Bearer token-a');
    expect(ready2.status).toBe(429);

    // Liveness /health remains exempt even when user and IP buckets are exhausted
    for (let i = 0; i < 3; i += 1) {
      const liveness = await request(app)
        .get('/api/v1/health')
        .set('X-Forwarded-For', '198.51.100.7');
      expect(liveness.status).toBe(200);
    }
  });
});
