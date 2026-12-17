
import assert from 'node:assert/strict';
import test from 'node:test';
import app from './app.js';

test('GET /api/v1/health returns the liveness response', async () => {
  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/v1/health`
    );

    assert.equal(response.status, 200);

    const body = await response.json() as {
      status: string;
      service: string;
      timestamp: string;
    };

    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'blanket-run-api');
    assert.ok(Number.isFinite(Date.parse(body.timestamp)));
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
