
import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';

import authRoutes from './modules/auth/auth.routes.js';
import { authenticate } from './middleware/authenticate.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { notFoundHandler } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import { env } from './config/env.js';
import { ApiError } from './utils/ApiError.js';
import { verifyDynamoDbAccess } from './db/dynamodb.js';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');

  // Security headers
  app.use(helmet());

  // CORS configuration
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.FRONTEND_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }

        callback(ApiError.forbidden('Origin not allowed'));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Request-Id',
        'Idempotency-Key',
      ],
      exposedHeaders: ['X-Request-Id'],
      credentials: false,
      maxAge: 600,
    }),
  );

  // Request middleware
  app.use(requestIdMiddleware);
  app.use(express.json({ limit: '1mb' }));

  // Application liveness check
  app.get('/api/v1/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'blanket-run-api',
      timestamp: new Date().toISOString(),
    });
  });

  // Authenticated infrastructure readiness check
  app.get(
    '/api/v1/health/ready',
    authenticate,
    async (_req, res) => {
      try {
        await verifyDynamoDbAccess();

        res.status(200).json({
          status: 'ok',
          service: 'blanket-run-api',
          dependencies: {
            dynamodb: 'ok',
            indexes: ['GSI1', 'GSI2', 'GSI3'],
          },
        });
      } catch {
        res.status(503).json({
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'DynamoDB is unavailable or its required indexes cannot be queried.',
          },
        });
      }
    },
  );

  // Authentication routes, including /auth/me
  app.use('/api/v1/auth', authRoutes);

  // Not found handler
  app.use(notFoundHandler);

  // Centralized error handling
  app.use(errorHandler);

  return app;
}

export const app = createApp();

export default app;
