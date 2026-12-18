
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { createApp } from './app.js';
import express from 'express';
import { z } from 'zod';

import { validate } from './middleware/validate.js';
import { errorHandler } from './middleware/errorHandler.js';

const app = createApp();

describe('Application integration tests', () => {
  it('returns healthy status from health endpoint', async () => {
    const response = await request(app)
      .get('/api/v1/health');

    assert.equal(response.status, 200);
    assert.equal(response.body.status, 'ok');
    assert.equal(response.body.service, 'blanket-run-api');
    assert.ok(response.body.timestamp);
  });

  it('returns 404 for unknown routes', async () => {
    const response = await request(app)
      .get('/api/v1/unknown');

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, 'NOT_FOUND');
  });

  it('rejects malformed JSON safely', async () => {
    const response = await request(app)
      .post('/api/v1/auth/me')
      .set('Content-Type', 'application/json')
      .send('{"invalid":');

    assert.equal(response.status, 400);
    assert.ok(response.body.error);
  });

  it('includes Helmet security headers', async () => {
    const response = await request(app)
      .get('/api/v1/health');

    assert.equal(
      response.headers['x-content-type-options'],
      'nosniff',
    );

    assert.ok(response.headers['content-security-policy']);
  });

  it('allows configured frontend origins', async () => {
    const response = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5173');

    assert.equal(response.status, 200);

    assert.equal(
      response.headers['access-control-allow-origin'],
      'http://localhost:5173',
    );
  });

  it('rejects unapproved frontend origins', async () => {
    const response = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://example.com');

    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
  });

  it('includes request ID in response headers', async () => {
    const response = await request(app)
      .get('/api/v1/health');

    assert.ok(response.headers['x-request-id']);
  });
});



describe('Validation and error handling security', () => {
  const validationApp = express();

  validationApp.use(express.json());

  const requestSchema = z.object({
    body: z.object({
      name: z.string().min(1),
    }).strict(),
    params: z.object({}),
    query: z.object({}),
  });

  validationApp.post(
    '/test-validation',
    validate(requestSchema),
    (req, res) => {
      res.status(200).json({ body: req.body });
    },
  );

  validationApp.use(errorHandler);

  it('rejects missing required fields', async () => {
    const response = await request(validationApp)
      .post('/test-validation')
      .send({});

    assert.equal(response.status, 400);
    assert.equal(
      response.body.error.code,
      'VALIDATION_ERROR',
    );
  });

  it('rejects unexpected request body fields', async () => {
    const response = await request(validationApp)
      .post('/test-validation')
      .send({
        name: 'Test User',
        isAdmin: true,
      });

    assert.equal(response.status, 400);
    assert.equal(
      response.body.error.code,
      'VALIDATION_ERROR',
    );
  });

  it('accepts valid request body data', async () => {
    const response = await request(validationApp)
      .post('/test-validation')
      .send({
        name: 'Test User',
      });

    assert.equal(response.status, 200);
    assert.equal(response.body.body.name, 'Test User');
  });

  it('returns a safe response for unexpected internal errors', async () => {
    const app = express();

    app.get('/test-error', (_req, _res, next) => {
      next(new Error('Sensitive database connection details'));
    });

    app.use(errorHandler);

    const response = await request(app)
      .get('/test-error');

    assert.equal(response.status, 500);

    assert.equal(
      response.body.error.code,
      'INTERNAL_ERROR',
    );

    assert.equal(
      response.body.error.message,
      'Internal server error',
    );

    assert.equal(
      JSON.stringify(response.body).includes('Sensitive'),
      false,
    );

    assert.equal(
      JSON.stringify(response.body).includes('stack'),
      false,
    );
  });
});
