import type { AdminDispatchService } from '../admin/admin-dispatch.service';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { idParamSchema, paginationQuerySchema } from '../../utils/validation';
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

  router.get('/:id/requests', authenticate(tokenVerifier), authorize('SHELTER_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema, query: paginationQuerySchema }), asyncHandler(async (req, res) => {
      const query = req.query as unknown as { limit: number; cursor?: string };
      res.json(await sheltersService.listShelterRequests(req.user!, String(req.params.id), query.limit, query.cursor));
    }));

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
  dispatch?: AdminDispatchService,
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

  router.get('/:id', authenticate(tokenVerifier), authorize('SHELTER_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema }), asyncHandler(async (req, res) => {
      res.json({ data: await sheltersService.getRequest(req.user!, String(req.params.id)) });
    }));

  router.patch(
    '/:id',
    authenticate(tokenVerifier),
    authorize('SHELTER_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema, body: updateRequestSchema }),
    asyncHandler(dispatch ? async (req, res) => {
      res.json({ data: await dispatch.changeDemand(req.user!, String(req.params.id), req.body) });
    } : controller.updateRequest),
  );

  router.post(
    '/:id/cancel',
    authenticate(tokenVerifier),
    authorize('SHELTER_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema, body: cancelRequestSchema }),
    asyncHandler(dispatch ? async (req, res) => {
      res.json({ data: await dispatch.changeDemand(req.user!, String(req.params.id), {}, req.body ?? {}) });
    } : controller.cancelRequest),
  );

  return router;
}
