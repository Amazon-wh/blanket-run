import type { AuthenticatedUser } from './common.types';
import type { DynamoRateLimiter } from '../middleware/rateLimit';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      user?: AuthenticatedUser;
      rateLimiter?: DynamoRateLimiter;
      rateLimitApplied?: boolean;
    }
  }
}

export {};
