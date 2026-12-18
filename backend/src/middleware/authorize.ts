import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { UserRole } from '../types/common.types';
import { ApiError } from '../utils/ApiError';

/**
 * Enforces role-based access control on an already-authenticated request.
 * Must be registered after `authenticate()`.
 */
export function authorize(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(ApiError.unauthorized('Authentication required'));
      return;
    }

    if (allowedRoles.length === 0 || !allowedRoles.includes(req.user.role)) {
      next(ApiError.forbidden('You do not have permission to perform this action'));
      return;
    }

    next();
  };
}
