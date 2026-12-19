import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { getEnv } from './config/env';
import type { DynamoRepository } from './config/dynamodb';
import type { DonationUploadService } from './modules/donations/uploads.service';
import { errorHandler } from './middleware/errorHandler';
import { notFoundMiddleware } from './middleware/notFound';
import { requestIdMiddleware } from './middleware/requestId';
import { createApiRouter } from './routes';
import type { TokenVerifier } from './services/tokenVerifier';
import { ApiError } from './utils/ApiError';

export interface CreateAppOptions {
  tokenVerifier?: TokenVerifier;
  dynamoRepository?: DynamoRepository;
  uploadService?: DonationUploadService;
  enableRateLimit?: boolean;
  rateLimiter?: import('./middleware/rateLimit').DynamoRateLimiter;
  checkReadiness?: () => Promise<void>;
  readinessTimeoutMs?: number;
  /**
   * Hook intended solely for automated tests to mount temporary routes
   * for exercising middleware (e.g. authorize, validate, errorHandler)
   * without polluting production routes.
   */
  mountExtraRoutes?: (app: Express) => void;
}

export function createApp(options?: CreateAppOptions): Express {
  const env = getEnv();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests without an Origin header (e.g., server-to-server, curl, API Gateway health checks)
        if (!origin) {
          callback(null, true);
          return;
        }
        if (
          env.FRONTEND_ORIGINS.includes('*') ||
          env.FRONTEND_ORIGINS.includes(origin)
        ) {
          callback(null, true);
          return;
        }
        callback(ApiError.forbidden('Origin not allowed by CORS policy'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Idempotency-Key'],
      maxAge: 600,
    }),
  );

  app.use(requestIdMiddleware);
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  app.use(
    '/api/v1',
    createApiRouter({
      tokenVerifier: options?.tokenVerifier,
      dynamoRepository: options?.dynamoRepository,
      uploadService: options?.uploadService,
      enableRateLimit: options?.enableRateLimit ?? env.NODE_ENV === 'production',
      rateLimiter: options?.rateLimiter,
      checkReadiness: options?.checkReadiness,
      readinessTimeoutMs: options?.readinessTimeoutMs,
    }),
  );

  if (options?.mountExtraRoutes) {
    options.mountExtraRoutes(app);
  }

  app.use(notFoundMiddleware);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
