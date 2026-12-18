import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import type { Server } from 'node:http';

import { createAuthenticate } from './authenticate.js';
import { USER_ROLES } from '../modules/auth/auth.types.js';
import { errorHandler } from './errorHandler.js';

type Claims = {
  sub: string;
  'cognito:groups'?: unknown;
};

async function withServer(
  verifier: (token: string) => Promise<Claims>,
  callback: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();

  app.get(
    '/protected',
    createAuthenticate(verifier),
    (req, res) => {
      res.status(200).json({ auth: req.auth });
    },
  );

  app.use(errorHandler);

  const server: Server = app.listen(0);

  try {
    const address = server.address();

    assert.ok(address && typeof address !== 'string');

    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test('missing token returns 401', async () => {
  await withServer(async () => ({ sub: 'user-1' }), async (url) => {
    const response = await fetch(`${url}/protected`);

    assert.equal(response.status, 401);
  });
});

test('invalid token returns 401', async () => {
  await withServer(async () => {
    throw new Error('Invalid token');
  }, async (url) => {
    const response = await fetch(`${url}/protected`, {
      headers: { Authorization: 'Bearer invalid-token' },
    });

    assert.equal(response.status, 401);
  });
});

test('all five supported roles are accepted', async () => {
  for (const role of USER_ROLES) {
    await withServer(
      async () => ({
        sub: 'user-123',
        'cognito:groups': [role],
      }),
      async (url) => {
        const response = await fetch(`${url}/protected`, {
          headers: { Authorization: 'Bearer valid-token' },
        });

        assert.equal(response.status, 200, `${role} should be accepted`);

        const body = await response.json() as {
          auth: { userId: string; role: string };
        };

        assert.equal(body.auth.userId, 'user-123');
        assert.equal(body.auth.role, role);
      },
    );
  }
});

test('unsupported role returns 403', async () => {
  await withServer(
    async () => ({
      sub: 'user-123',
      'cognito:groups': ['UNKNOWN_ROLE'],
    }),
    async (url) => {
      const response = await fetch(`${url}/protected`, {
        headers: { Authorization: 'Bearer valid-token' },
      });

      assert.equal(response.status, 403);
    },
  );
});

test('multiple supported roles return 403', async () => {
  await withServer(
    async () => ({
      sub: 'user-123',
      'cognito:groups': ['DONOR', 'ADMIN'],
    }),
    async (url) => {
      const response = await fetch(`${url}/protected`, {
        headers: { Authorization: 'Bearer valid-token' },
      });

      assert.equal(response.status, 403);
    },
  );
});

test('missing subject returns 401', async () => {
  await withServer(
    async () => ({ sub: '' }),
    async (url) => {
      const response = await fetch(`${url}/protected`, {
        headers: { Authorization: 'Bearer valid-token' },
      });

      assert.equal(response.status, 401);
    },
  );
});