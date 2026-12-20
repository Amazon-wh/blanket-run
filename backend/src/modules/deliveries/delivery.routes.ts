import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { idParamSchema } from '../../utils/validation';
import { DeliveryController } from './delivery.controller';
import { completeDeliverySchema, pickupDeliverySchema } from './delivery.schema';
import type { DeliveryService } from './delivery.service';

export function createDeliveriesRouter(
  tokenVerifier: TokenVerifier | undefined,
  deliveryService: DeliveryService,
): Router {
  const router = Router();
  const controller = new DeliveryController(deliveryService);

  router.post(
    '/:id/pickup',
    authenticate(tokenVerifier),
    authorize('VOLUNTEER'),
    validate({ params: idParamSchema, body: pickupDeliverySchema }),
    asyncHandler(controller.pickupDelivery),
  );

  router.post(
    '/:id/complete',
    authenticate(tokenVerifier),
    authorize('SHELTER_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema, body: completeDeliverySchema }),
    asyncHandler(controller.completeDelivery),
  );

  return router;
}
