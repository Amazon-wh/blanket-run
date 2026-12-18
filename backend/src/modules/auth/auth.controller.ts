
import type { RequestHandler } from 'express';
import { ApiError } from '../../utils/ApiError.js';

export const getCurrentUser: RequestHandler = (req, res, next) => {
  if (!req.auth) {
    next(ApiError.unauthorized());
    return;
  }

  const email =
    typeof req.auth.email === 'string' ? req.auth.email : '';

  res.status(200).json({
    userId: req.auth.userId,
    name: email || req.auth.userId,
    email,
    role: req.auth.role,
  });
};
