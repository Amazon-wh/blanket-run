import express, { type ErrorRequestHandler } from 'express';
import { authenticatedUser, requireAuthentication } from './auth/auth.ts';
import { verifyDynamoDbAccess } from './db/dynamodb.ts';

export function createApp() {
  const app = express();
  const frontendOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173';

  app.use(express.json({ limit: '1mb' }));
  app.use((request, response, next) => {
    if (request.headers.origin === frontendOrigin) {
      response.setHeader('Access-Control-Allow-Origin', frontendOrigin);
      response.setHeader('Vary', 'Origin');
    }

    if (request.method !== 'OPTIONS') {
      next();
      return;
    }

    if (request.headers.origin && request.headers.origin !== frontendOrigin) {
      response.status(403).end();
      return;
    }

    response
      .setHeader('Access-Control-Allow-Headers', 'authorization,content-type,idempotency-key')
      .setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS')
      .status(204)
      .end();
  });

  app.get('/api/v1/health', (_request, response) => {
    response.status(200).json({
      status: 'ok',
      service: 'blanket-run-api',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/health/ready', requireAuthentication, async (_request, response) => {
    try {
      await verifyDynamoDbAccess();
      response.status(200).json({
        status: 'ok',
        service: 'blanket-run-api',
        dependencies: { dynamodb: 'ok', indexes: ['GSI1', 'GSI2', 'GSI3'] },
      });
    } catch (error) {
      console.error('DynamoDB readiness check failed:', error);
      response.status(503).json({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'DynamoDB is unavailable or its required indexes cannot be queried.',
        },
      });
    }
  });

  app.get('/api/v1/auth/me', requireAuthentication, (request, response) => {
    response.status(200).json(authenticatedUser(request));
  });

  app.use((_request, response) => {
    response.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Route not found.' },
    });
  });

  const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
    console.error('API request failed:', error);
    response.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
    });
  };
  app.use(errorHandler);

  return app;
}

export const app = createApp();
