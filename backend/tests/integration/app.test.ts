import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app';
import { handler as lambdaHandler } from '../../src/lambda';
import { authenticate } from '../../src/middleware/authenticate';
import { authorize } from '../../src/middleware/authorize';
import { validate } from '../../src/middleware/validate';
import { CognitoTokenVerifier } from '../../src/services/tokenVerifier';
import type { UserRole } from '../../src/types/common.types';
import { ApiError } from '../../src/utils/ApiError';
import { asyncHandler } from '../../src/utils/asyncHandler';

describe('Blanket Run Backend Integration Tests', () => {
  const issuer = 'https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_devPool';
  const clientId = 'dev-cognito-client-id';

  let privateKey: CryptoKey;
  let verifier: CognitoTokenVerifier;
  let app: ReturnType<typeof createApp>;

  async function signRoleToken(role: UserRole, userId = `user-${role.toLowerCase()}`): Promise<string> {
    return new SignJWT({
      token_use: 'id',
      email: `${role.toLowerCase()}@blanketrun.org`,
      'cognito:groups': [role],
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setSubject(userId)
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey);
  }

  beforeAll(async () => {
    const kp = await generateKeyPair('RS256');
    privateKey = kp.privateKey;
    const jwk: JWK = await exportJWK(kp.publicKey);
    jwk.kid = 'test-key-1';
    jwk.alg = 'RS256';
    jwk.use = 'sig';

    verifier = new CognitoTokenVerifier({
      issuer,
      audience: clientId,
      clientId,
      keyResolver: createLocalJWKSet({ keys: [jwk] }),
    });

    const testDonationVerifySchema = z
      .object({
        verifiedQuantity: z.number().int().positive(),
        notes: z.string().max(200).optional(),
      })
      .strict();

    app = createApp({
      tokenVerifier: verifier,
      mountExtraRoutes: (expressApp) => {
        expressApp.get(
          '/api/v1/_test/admin-only',
          authenticate(verifier),
          authorize('ADMIN'),
          (_req, res) => {
            res.status(200).json({ ok: true });
          },
        );

        expressApp.post(
          '/api/v1/_test/inventory/adjust',
          authenticate(verifier),
          authorize('CENTRE_OPERATOR', 'ADMIN'),
          (_req, res) => {
            res.status(200).json({ ok: true });
          },
        );

        expressApp.post(
          '/api/v1/_test/donations/:id/verify',
          authenticate(verifier),
          authorize('CENTRE_OPERATOR'),
          validate({ body: testDonationVerifySchema }),
          (_req, res) => {
            res.status(200).json({ ok: true });
          },
        );

        expressApp.post(
          '/api/v1/_test/donor-only',
          authenticate(verifier),
          authorize('DONOR'),
          (_req, res) => {
            res.status(200).json({ ok: true });
          },
        );

        expressApp.get(
          '/api/v1/_test/unexpected-error',
          asyncHandler(async () => {
            throw new Error('Sensitive database connection string leak');
          }),
        );

        expressApp.post('/api/v1/_test/conflict/:code', (req, _res, next) => {
          const code = req.params.code as
            | 'INSUFFICIENT_INVENTORY'
            | 'ALREADY_SCANNED'
            | 'STATE_CONFLICT';
          next(ApiError.conflict(`Conflict: ${code}`, code));
        });
      },
    });
  });

  describe('Application & Health', () => {
    it('initializes and returns expected response on GET /api/v1/health', async () => {
      const res = await request(app).get('/api/v1/health');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.service).toBe('blanket-run-backend');
      expect(res.body.status).toBe('healthy');
      expect(typeof res.body.timestamp).toBe('string');
      expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
    });

    it('returns 404 with standard error format for unknown endpoints', async () => {
      const res = await request(app).get('/api/v1/nonexistent-route');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: {
          code: 'NOT_FOUND',
          message: expect.stringContaining('not found'),
        },
      });
    });

    it('handles malformed JSON safely with 400 BAD_REQUEST', async () => {
      const res = await request(app)
        .post('/api/v1/_test/conflict/STATE_CONFLICT')
        .set('Content-Type', 'application/json')
        .send('{"invalid": json');

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: {
          code: 'BAD_REQUEST',
          message: 'Malformed JSON in request body',
        },
      });
    });
  });

  describe('Authentication (GET /api/v1/auth/me)', () => {
    it('returns 401 when Authorization header is missing', async () => {
      const res = await request(app).get('/api/v1/auth/me');

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 when token is invalid', async () => {
      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer invalid.jwt.token');

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 when token is expired', async () => {
      const expired = await new SignJWT({
        token_use: 'id',
        'cognito:groups': ['DONOR'],
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
        .setSubject('user-1')
        .setIssuer(issuer)
        .setAudience(clientId)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
        .sign(privateKey);

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${expired}`);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns 401 when issuer or audience is invalid', async () => {
      const wrongIssuer = await new SignJWT({
        token_use: 'id',
        'cognito:groups': ['DONOR'],
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
        .setSubject('user-1')
        .setIssuer('https://untrusted.example.com')
        .setAudience(clientId)
        .setIssuedAt()
        .setExpirationTime('15m')
        .sign(privateKey);

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${wrongIssuer}`);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns authenticated identity and role for a valid token', async () => {
      const token = await signRoleToken('CENTRE_OPERATOR', 'centre-op-42');

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        success: true,
        data: {
          userId: 'centre-op-42',
          role: 'CENTRE_OPERATOR',
          email: 'centre_operator@blanketrun.org',
          groups: ['CENTRE_OPERATOR'],
        },
      });
    });
  });

  describe('Authorization (RBAC)', () => {
    it('prevents DONOR from accessing ADMIN only endpoints', async () => {
      const token = await signRoleToken('DONOR');
      const res = await request(app)
        .get('/api/v1/_test/admin-only')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('prevents VOLUNTEER from performing unauthorized inventory operations', async () => {
      const token = await signRoleToken('VOLUNTEER');
      const res = await request(app)
        .post('/api/v1/_test/inventory/adjust')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('prevents SHELTER_OPERATOR from verifying donations', async () => {
      const token = await signRoleToken('SHELTER_OPERATOR');
      const res = await request(app)
        .post('/api/v1/_test/donations/don-1/verify')
        .set('Authorization', `Bearer ${token}`)
        .send({ verifiedQuantity: 10 });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('prevents CENTRE_OPERATOR from performing unauthorized admin actions', async () => {
      const token = await signRoleToken('CENTRE_OPERATOR');
      const res = await request(app)
        .get('/api/v1/_test/admin-only')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('allows ADMIN only on endpoints permitted by the policy', async () => {
      const token = await signRoleToken('ADMIN');

      const adminRes = await request(app)
        .get('/api/v1/_test/admin-only')
        .set('Authorization', `Bearer ${token}`);
      expect(adminRes.status).toBe(200);

      const donorOnlyRes = await request(app)
        .post('/api/v1/_test/donor-only')
        .set('Authorization', `Bearer ${token}`);
      expect(donorOnlyRes.status).toBe(403);
      expect(donorOnlyRes.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('Validation and Error Handling', () => {
    it('returns structured 422 validation errors for invalid or unexpected fields', async () => {
      const token = await signRoleToken('CENTRE_OPERATOR');
      const res = await request(app)
        .post('/api/v1/_test/donations/don-1/verify')
        .set('Authorization', `Bearer ${token}`)
        .send({ verifiedQuantity: -5, unexpectedField: 'hack' });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.error.details)).toBe(true);
      expect(res.body.error.details.length).toBeGreaterThanOrEqual(1);
    });

    it('does not expose internal details or stack traces on unexpected server errors', async () => {
      const res = await request(app).get('/api/v1/_test/unexpected-error');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected internal server error occurred',
        },
      });
      expect(JSON.stringify(res.body)).not.toContain('Sensitive database');
    });

    it('retains specific conflict error codes and 409 status', async () => {
      for (const code of ['INSUFFICIENT_INVENTORY', 'ALREADY_SCANNED', 'STATE_CONFLICT']) {
        const res = await request(app).post(`/api/v1/_test/conflict/${code}`);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe(code);
      }
    });
  });

  describe('AWS Lambda Handler (API Gateway HTTP API v2)', () => {
    it('routes GET /api/v1/health through serverless-http without starting a server', async () => {
      const event: APIGatewayProxyEventV2 = {
        version: '2.0',
        routeKey: 'ANY /api/v1/{proxy+}',
        rawPath: '/api/v1/health',
        rawQueryString: '',
        headers: {
          accept: 'application/json',
        },
        requestContext: {
          accountId: '123456789012',
          apiId: 'api-id',
          domainName: 'api.example.com',
          domainPrefix: 'api',
          http: {
            method: 'GET',
            path: '/api/v1/health',
            protocol: 'HTTP/1.1',
            sourceIp: '127.0.0.1',
            userAgent: 'vitest',
          },
          requestId: 'req-lambda-1',
          routeKey: 'ANY /api/v1/{proxy+}',
          stage: '$default',
          time: '17/Dec/2026:12:00:00 +0000',
          timeEpoch: 1797508800000,
        },
        isBase64Encoded: false,
      };

      const context = {
        awsRequestId: 'aws-req-123',
      } as Context;

      const response = (await lambdaHandler(event, context)) as {
        statusCode: number;
        body: string;
      };

      expect(response.statusCode).toBe(200);
      const parsed = JSON.parse(response.body);
      expect(parsed.success).toBe(true);
      expect(parsed.service).toBe('blanket-run-backend');
      expect(parsed.status).toBe('healthy');
    });
  });
});
