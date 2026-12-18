import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { idParamSchema } from '../../utils/validation';
import { SheltersController } from './shelters.controller';
import {
  cancelRequestSchema,
  createRequestSchema,
  createShelterSchema,
  openRequestsQuerySchema,
  updateRequestSchema,
} from './shelters.schemas';
import { SheltersService } from './shelters.service';

export function createSheltersRouter(
  tokenVerifier?: TokenVerifier,
  sheltersService = new SheltersService(),
): Router {
  const router = Router();
  const controller = new SheltersController(sheltersService);

  router.post(
    '/',
    authenticate(tokenVerifier),
    authorize('ADMIN', 'SHELTER_OPERATOR'),
    validate({ body: createShelterSchema }),
    asyncHandler(controller.registerShelter),
  );

  router.get(
    '/:id',
    authenticate(tokenVerifier),
    authorize('ADMIN', 'SHELTER_OPERATOR'),
    validate({ params: idParamSchema }),
    asyncHandler(controller.getShelterById),
  );

  router.post(
    '/:id/requests',
    authenticate(tokenVerifier),
    authorize('SHELTER_OPERATOR'),
    validate({ params: idParamSchema, body: createRequestSchema }),
    asyncHandler(controller.createRequest),
  );

  return router;
}

export function createRequestsRouter(
  tokenVerifier?: TokenVerifier,
  sheltersService = new SheltersService(),
): Router {
  const router = Router();
  const controller = new SheltersController(sheltersService);

  router.get(
    '/open',
    authenticate(tokenVerifier),
    authorize('CENTRE_OPERATOR', 'SHELTER_OPERATOR', 'VOLUNTEER', 'ADMIN'),
    validate({ query: openRequestsQuerySchema }),
    asyncHandler(controller.listOpenRequests),
  );

  router.patch(
    '/:id',
    authenticate(tokenVerifier),
    authorize('SHELTER_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema, body: updateRequestSchema }),
    asyncHandler(controller.updateRequest),
  );

  router.post(
    '/:id/cancel',
    authenticate(tokenVerifier),
    authorize('SHELTER_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema, body: cancelRequestSchema }),
    asyncHandler(controller.cancelRequest),
  );

  return router;
}
