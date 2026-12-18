import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';

import { authorize } from './authorize.js';
import { USER_ROLES } from '../modules/auth/auth.types.js';
import { errorHandler } from './errorHandler.js';

test('only ADMIN can access an admin-only route', async () => {
  for (const role of USER_ROLES) {
    const app = express();

    app.get('/admin', (req, _res, next) => {
      req.auth = {
         userId: 'test-user',
         email: 'test@example.com',
         role,
         groups: [role],
      };
      next();
    }, authorize('ADMIN'), (_req, res) => {
      res.status(200).json({ success: true });
    });

    app.use(errorHandler);

    const server = app.listen(0);

    try {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');

      const response = await fetch(
        `http://127.0.0.1:${address.port}/admin`,
      );

      assert.equal(
        response.status,
        role === 'ADMIN' ? 200 : 403,
        `Unexpected authorization result for ${role}`,
      );
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  }
});

test('authorization without authentication returns 401', async () => {
  const app = express();

  app.get('/admin', authorize('ADMIN'), (_req, res) => {
    res.sendStatus(200);
  });

  app.use(errorHandler);

  const server = app.listen(0);

  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    const response = await fetch(
      `http://127.0.0.1:${address.port}/admin`,
    );

    assert.equal(response.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});