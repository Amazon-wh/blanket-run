import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getDefaultTokenVerifier, type TokenVerifier } from '../services/tokenVerifier';
import { ApiError } from '../utils/ApiError';
import { applyRateLimit } from './rateLimit';

/**
 * Verifies the Bearer JWT from the Authorization header and attaches
 * the verified identity (`req.user`) to the request.
 *
 * When a `DynamoRateLimiter` is attached to `req`, enforces rate limiting:
 * - On valid auth: uses verified `req.user.userId` with the route's category.
 * - On missing/invalid auth: uses IP-based `auth` rate limiting (ignoring any
 *   client-supplied user ID headers or query parameters).
 */
export function authenticate(verifier?: TokenVerifier): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.header('authorization');
      if (!authHeader) {
        throw ApiError.unauthorized('Missing Authorization header');
      }

      const parts = authHeader.split(' ');
      if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1].trim()) {
        throw ApiError.unauthorized('Authorization header must use Bearer token format');
      }

      const token = parts[1].trim();
      const activeVerifier = verifier ?? getDefaultTokenVerifier();
      const user = await activeVerifier.verify(token);

      req.user = user;

      if (req.rateLimiter) {
        const allowed = await applyRateLimit(req, res, req.rateLimiter);
        if (!allowed) {
          return;
        }
      }

      next();
    } catch (error) {
      if (req.rateLimiter && !req.user) {
        const allowed = await applyRateLimit(req, res, req.rateLimiter, {
          categoryOverride: 'auth',
        });
        if (!allowed) {
          return;
        }
      }
      next(error);
    }
  };
}
