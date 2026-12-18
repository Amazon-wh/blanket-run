import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { idParamSchema, paginationQuerySchema } from '../../utils/validation';
import { InventoryController } from './inventory.controller';
import { addStockSchema } from './inventory.schemas';
import { InventoryService } from './inventory.service';

export function createCentresRouter(
  tokenVerifier?: TokenVerifier,
  inventoryService = new InventoryService(),
): Router {
  const router = Router();
  const controller = new InventoryController(inventoryService);

  router.get(
    '/',
    authenticate(tokenVerifier),
    validate({ query: paginationQuerySchema }),
    asyncHandler(controller.listCentres),
  );

  router.get(
    '/:id/inventory',
    authenticate(tokenVerifier),
    authorize('CENTRE_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema }),
    asyncHandler(controller.getCentreInventory),
  );

  router.post(
    '/:id/stock',
    authenticate(tokenVerifier),
    authorize('CENTRE_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema, body: addStockSchema }),
    asyncHandler(controller.addStock),
  );

  return router;
}
