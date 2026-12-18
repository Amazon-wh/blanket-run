import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getDefaultTokenVerifier, type TokenVerifier } from '../services/tokenVerifier';
import { ApiError } from '../utils/ApiError';

/**
 * Verifies the Bearer JWT from the Authorization header and attaches
 * the verified identity (`req.user`) to the request.
 */
export function authenticate(verifier?: TokenVerifier): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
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
      next();
    } catch (error) {
      next(error);
    }
  };
}
