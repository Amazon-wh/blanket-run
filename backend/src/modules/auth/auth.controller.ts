import type { RequestHandler } from 'express';
import { ApiError } from '../../utils/ApiError.js';

export const getCurrentUser: RequestHandler = (req, res, next) => {
  if (!req.auth) {
    next(ApiError.unauthorized());
    return;
  }

  res.status(200).json({
    userId: req.auth.userId,
    role: req.auth.role,
  });
};