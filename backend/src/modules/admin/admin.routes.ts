import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { AdminController } from './admin.controller';
import type { AdminService } from './admin.service';

export function createAdminRouter(
  tokenVerifier: TokenVerifier | undefined,
  adminService: AdminService,
): Router {
  const router = Router();
  const controller = new AdminController(adminService);

  router.get(
    '/map-data',
    authenticate(tokenVerifier),
    authorize('ADMIN'),
    asyncHandler(controller.getMapData),
  );

  return router;
}
