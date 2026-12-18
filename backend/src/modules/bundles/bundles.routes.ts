import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { idParamSchema, paginationQuerySchema } from '../../utils/validation';
import { DonationsRepository } from '../donations/donations.repository';
import { DonationsService } from '../donations/donations.service';
import { InventoryService } from '../inventory/inventory.service';
import { BundlesController } from './bundles.controller';
import { BundlesRepository } from './bundles.repository';
import { createBundleSchema } from './bundles.schemas';
import { BundlesService } from './bundles.service';

function defaultBundlesService(): BundlesService {
  const inventoryService = new InventoryService();
  const donationsService = new DonationsService(new DonationsRepository(), inventoryService);
  return new BundlesService(new BundlesRepository(), inventoryService, donationsService);
}

export function createBundlesRouter(
  tokenVerifier?: TokenVerifier,
  bundlesService = defaultBundlesService(),
): Router {
  const router = Router();
  const controller = new BundlesController(bundlesService);

  router.post(
    '/',
    authenticate(tokenVerifier),
    authorize('CENTRE_OPERATOR', 'ADMIN'),
    validate({ body: createBundleSchema }),
    asyncHandler(controller.createBundle),
  );

  return router;
}

export function createCentreBundlesRouter(
  tokenVerifier?: TokenVerifier,
  bundlesService = defaultBundlesService(),
): Router {
  const router = Router();
  const controller = new BundlesController(bundlesService);

  router.get(
    '/:id/bundles',
    authenticate(tokenVerifier),
    authorize('CENTRE_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema, query: paginationQuerySchema }),
    asyncHandler(controller.listCentreBundles),
  );

  return router;
}
