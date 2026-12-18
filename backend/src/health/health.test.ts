import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../app.js';

const server = createApp().listen(0);
const address = server.address();
if (!address || typeof address === 'string') {
  throw new Error('Test server failed to bind to an ephemeral port.');
}
const baseUrl = `http://127.0.0.1:${address.port}`;

after(() => new Promise<void>((resolve, reject) => {
  server.close((error) => (error ? reject(error) : resolve()));
}));

test('GET /api/v1/health returns the public health response', async () => {
  const response = await fetch(`${baseUrl}/api/v1/health`);
  const body = (await response.json()) as {
    status: string;
    service: string;
    timestamp: string;
  };

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'blanket-run-api');
  assert.equal(new Date(body.timestamp).toISOString(), body.timestamp);
});

test('protected API routes reject requests without a bearer token', async () => {
  const response = await fetch(`${baseUrl}/api/v1/auth/me`);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    error: { code: 'UNAUTHORIZED', message: 'Bearer token is required.' },
  });
});

test('unknown routes return a not-found response', async () => {
  const response = await fetch(`${baseUrl}/api/v1/not-implemented`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: { code: 'NOT_FOUND', message: 'Route not found.' },
  });
});
