
import type { RequestHandler } from 'express';
import { ApiError } from '../utils/ApiError.js';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(ApiError.notFound('The requested endpoint does not exist'));
};
