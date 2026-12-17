import assert from 'node:assert/strict';
import express from 'express';
import test from 'node:test';
import serverless from 'serverless-http';
import { authenticatedUser, requireRoles } from './auth/auth.ts';
import { handler } from './lambda.ts';

const roles = [
  'DONOR',
  'CENTRE_OPERATOR',
  'SHELTER_OPERATOR',
  'VOLUNTEER',
  'ADMIN',
] as const;

test('Lambda adapter exposes trusted API Gateway JWT claims for /auth/me', async () => {
  for (const role of roles) {
    const event = {
      version: '2.0',
      routeKey: 'GET /api/v1/auth/me',
      rawPath: '/api/v1/auth/me',
      rawQueryString: '',
      headers: { host: 'example.execute-api.ap-south-1.amazonaws.com' },
      requestContext: {
        accountId: '123456789012',
        apiId: 'example',
        domainName: 'example.execute-api.ap-south-1.amazonaws.com',
        domainPrefix: 'example',
        http: {
          method: 'GET',
          path: '/api/v1/auth/me',
          protocol: 'HTTP/1.1',
          sourceIp: '127.0.0.1',
          userAgent: 'node-test',
        },
        requestId: 'request-id',
        routeKey: 'GET /api/v1/auth/me',
        stage: '$default',
        time: new Date().toUTCString(),
        timeEpoch: Date.now(),
        authorizer: {
          jwt: {
            claims: {
              sub: 'cognito-user-id',
              email: 'user@example.test',
              'cognito:groups': JSON.stringify([role]),
            },
            scopes: [],
          },
        },
      },
      isBase64Encoded: false,
    };

    const result = await handler(event, {});
    assert.ok('statusCode' in result);
    assert.ok('body' in result);
    assert.equal(result.statusCode, 200);
    assert.deepEqual(JSON.parse(result.body as string), {
      userId: 'cognito-user-id',
      name: 'user@example.test',
      email: 'user@example.test',
      role,
    });
  }
});

test('role middleware allows only the configured Cognito group', async () => {
  const app = express();
  app.get('/admin-only', requireRoles('ADMIN'), (request, response) => {
    response.json(authenticatedUser(request));
  });
  const adminHandler = serverless(app);

  const makeEvent = (role: (typeof roles)[number]) => ({
    version: '2.0',
    routeKey: 'GET /admin-only',
    rawPath: '/admin-only',
    rawQueryString: '',
    headers: { host: 'example.execute-api.ap-south-1.amazonaws.com' },
    requestContext: {
      accountId: '123456789012',
      apiId: 'example',
      domainName: 'example.execute-api.ap-south-1.amazonaws.com',
      domainPrefix: 'example',
      http: {
        method: 'GET',
        path: '/admin-only',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'node-test',
      },
      requestId: 'request-id',
      routeKey: 'GET /admin-only',
      stage: '$default',
      time: new Date().toUTCString(),
      timeEpoch: Date.now(),
      authorizer: {
        jwt: {
          claims: { sub: 'cognito-user-id', 'cognito:groups': JSON.stringify([role]) },
          scopes: [],
        },
      },
    },
    isBase64Encoded: false,
  });

  const adminResponse = await adminHandler(makeEvent('ADMIN'), {});
  assert.ok('statusCode' in adminResponse);
  assert.ok('body' in adminResponse);
  assert.equal(adminResponse.statusCode, 200);
  assert.equal(JSON.parse(adminResponse.body as string).role, 'ADMIN');

  const donorResponse = await adminHandler(makeEvent('DONOR'), {});
  assert.ok('statusCode' in donorResponse);
  assert.ok('body' in donorResponse);
  assert.equal(donorResponse.statusCode, 403);
  assert.deepEqual(JSON.parse(donorResponse.body as string), {
    error: { code: 'FORBIDDEN', message: 'Your role cannot access this resource.' },
  });
});
