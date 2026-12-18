import type { RequestHandler } from 'express';
import type { UserRole } from '../modules/auth/auth.types.js';
import { ApiError } from '../utils/ApiError.js';

export function authorize(...allowedRoles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(ApiError.unauthorized());
      return;
    }

    if (!allowedRoles.includes(req.auth.role)) {
      next(ApiError.forbidden());
      return;
    }

    next();
  };
}