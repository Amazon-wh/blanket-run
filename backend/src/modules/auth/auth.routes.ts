import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { getMeHandler } from './auth.controller';

export function createAuthRouter(tokenVerifier?: TokenVerifier): Router {
  const router = Router();

  router.get('/me', authenticate(tokenVerifier), asyncHandler(getMeHandler));

  return router;
}
