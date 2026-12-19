import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

export function createAnalyticsRouter(verifier?: TokenVerifier, service = new AnalyticsService()): Router {
  const router = Router();
  const controller = new AnalyticsController(service);
  router.get('/analytics', authenticate(verifier), authorize('ADMIN'), asyncHandler(controller.getSnapshot));
  router.get('/analytics/heatmap', authenticate(verifier), authorize('ADMIN'), asyncHandler(controller.getHeatmap));
  return router;
}

