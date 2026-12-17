import { Router, type Request, type Response } from 'express';
import { createAuthRouter } from '../modules/auth/auth.routes';
import type { TokenVerifier } from '../services/tokenVerifier';

export interface ApiRouterOptions {
  tokenVerifier?: TokenVerifier;
}

export function createApiRouter(options?: ApiRouterOptions): Router {
  const router = Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      service: 'blanket-run-backend',
      status: 'healthy',
      timestamp: new Date().toISOString(),
    });
  });

  router.use('/auth', createAuthRouter(options?.tokenVerifier));

  return router;
}
