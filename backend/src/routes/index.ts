import { AdminDispatchService } from '../modules/admin/admin-dispatch.service';
import { AdminMapService } from '../modules/admin/admin-map.service';
import { createAdminRouter } from '../modules/admin/admin.routes';
import { createRoutingService } from '../modules/admin/routing';
import { Router, type Request, type Response } from 'express';
import type { DynamoRepository } from '../config/dynamodb';
import { createAuthRouter } from '../modules/auth/auth.routes';
import { BundlesRepository } from '../modules/bundles/bundles.repository';
import { createBundlesRouter, createCentreBundlesRouter } from '../modules/bundles/bundles.routes';
import { BundlesService } from '../modules/bundles/bundles.service';
import { DonationsRepository } from '../modules/donations/donations.repository';
import { createDonationsRouter } from '../modules/donations/donations.routes';
import { DonationsService } from '../modules/donations/donations.service';
import { DonationUploadService } from '../modules/donations/uploads.service';
import { InventoryRepository } from '../modules/inventory/inventory.repository';
import { createCentresRouter } from '../modules/inventory/inventory.routes';
import { InventoryService } from '../modules/inventory/inventory.service';
import { SheltersRepository } from '../modules/shelters/shelters.repository';
import { createRequestsRouter, createSheltersRouter } from '../modules/shelters/shelters.routes';
import { SheltersService } from '../modules/shelters/shelters.service';
import { VolunteersRepository } from '../modules/volunteers/volunteers.repository';
import { createVolunteersRouter } from '../modules/volunteers/volunteers.routes';
import { VolunteersService } from '../modules/volunteers/volunteers.service';
import { AnalyticsRepository } from '../modules/analytics/analytics.repository';
import { createAnalyticsRouter } from '../modules/analytics/analytics.routes';
import { AnalyticsService } from '../modules/analytics/analytics.service';
import { DispatchRepository } from '../modules/dispatch/dispatch.repository';
import { createDispatchRouter } from '../modules/dispatch/dispatch.routes';
import { DispatchService } from '../modules/dispatch/dispatch.service';
import { MatchingService } from '../modules/dispatch/matching.service';
import { authenticate } from '../middleware/authenticate';
import { attachRateLimiter, type DynamoRateLimiter } from '../middleware/rateLimit';
import { createNearbyRouter } from './nearby';
import { verifyDynamoDbAccess } from '../config/readiness';
import type { TokenVerifier } from '../services/tokenVerifier';

const DEFAULT_READINESS_TIMEOUT_MS = 2500;

export interface ApiRouterOptions {
  tokenVerifier?: TokenVerifier;
  dynamoRepository?: DynamoRepository;
  uploadService?: DonationUploadService;
  rateLimiter?: DynamoRateLimiter;
  enableRateLimit?: boolean;
  checkReadiness?: () => Promise<void>;
  readinessTimeoutMs?: number;
}

async function runWithTimeout(
  fn: () => Promise<void>,
  timeoutMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      fn(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('READINESS_TIMEOUT')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export function createApiRouter(options?: ApiRouterOptions): Router {
  const router = Router();

  const uploadService = options?.uploadService ?? new DonationUploadService();
  const inventoryService = new InventoryService(
    new InventoryRepository(options?.dynamoRepository),
  );
  const donationsService = new DonationsService(
    new DonationsRepository(options?.dynamoRepository),
    inventoryService,
    uploadService,
  );
  const bundlesService = new BundlesService(
    new BundlesRepository(options?.dynamoRepository),
    inventoryService,
    donationsService,
  );
  const sheltersService = new SheltersService(
    new SheltersRepository(options?.dynamoRepository),
  );
  const volunteersService = new VolunteersService(
    new VolunteersRepository(options?.dynamoRepository),
  );

  router.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      service: 'blanket-run-backend',
      status: 'healthy',
      timestamp: new Date().toISOString(),
    });
  });

  if (options?.enableRateLimit || options?.rateLimiter) {
    router.use(
      attachRateLimiter({
        limiter: options.rateLimiter,
        enabled: options.enableRateLimit ?? true,
      }),
    );
  }

  router.get('/health/ready', authenticate(options?.tokenVerifier), async (_req, res) => {
    const check = options?.checkReadiness ?? verifyDynamoDbAccess;
    const timeoutMs = options?.readinessTimeoutMs ?? DEFAULT_READINESS_TIMEOUT_MS;
    try {
      await runWithTimeout(check, timeoutMs);
      res.status(200).json({
        status: 'ok',
        dependencies: { dynamodb: 'ok', indexes: ['GSI1', 'GSI2', 'GSI3'] },
      });
    } catch {
      res.status(503).json({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'DynamoDB readiness check failed',
        },
      });
    }
  });

  router.use(createNearbyRouter(options?.tokenVerifier, options?.dynamoRepository));
  router.use('/auth', createAuthRouter(options?.tokenVerifier));
  router.use(
    '/donations',
    createDonationsRouter(options?.tokenVerifier, donationsService, uploadService),
  );
  router.use('/centres', createCentresRouter(options?.tokenVerifier, inventoryService));
  router.use('/centres', createCentreBundlesRouter(options?.tokenVerifier, bundlesService));
  router.use('/bundles', createBundlesRouter(options?.tokenVerifier, bundlesService));
  const dispatch = new DispatchService(new DispatchRepository(options?.dynamoRepository));
  router.use(createDispatchRouter(dispatch, new MatchingService(dispatch, sheltersService), options?.tokenVerifier));
  router.use('/shelters', createSheltersRouter(options?.tokenVerifier, sheltersService));
  const adminDispatch = new AdminDispatchService(dispatch, sheltersService);
  router.use(createAdminRouter(adminDispatch, new AdminMapService(dispatch, sheltersService), createRoutingService(), options?.tokenVerifier));
  router.use('/requests', createRequestsRouter(options?.tokenVerifier, sheltersService, adminDispatch));
  router.use('/volunteers', createVolunteersRouter(options?.tokenVerifier, volunteersService));
  router.use('/admin', createAnalyticsRouter(
    options?.tokenVerifier,
    new AnalyticsService(new AnalyticsRepository(options?.dynamoRepository)),
  ));

  return router;
}
