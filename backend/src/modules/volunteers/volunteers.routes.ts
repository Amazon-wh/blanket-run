import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { idParamSchema } from '../../utils/validation';
import { VolunteersController } from './volunteers.controller';
import {
  updateVolunteerStatusSchema,
  upsertVolunteerProfileSchema,
} from './volunteers.schemas';
import { VolunteersService } from './volunteers.service';

export function createVolunteersRouter(
  tokenVerifier?: TokenVerifier,
  volunteersService = new VolunteersService(),
): Router {
  const router = Router();
  const controller = new VolunteersController(volunteersService);

  router.get(
    '/me',
    authenticate(tokenVerifier),
    authorize('VOLUNTEER'),
    asyncHandler(controller.getMyProfile),
  );

  router.put(
    '/profile',
    authenticate(tokenVerifier),
    authorize('VOLUNTEER'),
    validate({ body: upsertVolunteerProfileSchema }),
    asyncHandler(controller.upsertProfile),
  );

  router.patch(
    '/status',
    authenticate(tokenVerifier),
    authorize('VOLUNTEER'),
    validate({ body: updateVolunteerStatusSchema }),
    asyncHandler(controller.updateStatus),
  );

  router.get(
    '/:id',
    authenticate(tokenVerifier),
    authorize('VOLUNTEER', 'ADMIN'),
    validate({ params: idParamSchema }),
    asyncHandler(controller.getProfileById),
  );

  return router;
}
