import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import { ApiError } from '../utils/ApiError';

export interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

function formatZodError(error: ZodError, location: 'body' | 'query' | 'params') {
  return error.issues.map((issue) => ({
    location,
    path: issue.path.join('.') || location,
    message: issue.message,
    code: issue.code,
  }));
}

/**
 * Validates request `body`, `query`, and/or `params` against Zod schemas
 * before the controller executes. Rejects invalid inputs with HTTP 422 VALIDATION_ERROR.
 */
export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const details: Array<{
      location: 'body' | 'query' | 'params';
      path: string;
      message: string;
      code: string;
    }> = [];

    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        details.push(...formatZodError(parsed.error, 'params'));
      } else {
        req.params = parsed.data;
      }
    }

    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        details.push(...formatZodError(parsed.error, 'query'));
      } else {
        req.query = parsed.data;
      }
    }

    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) {
        details.push(...formatZodError(parsed.error, 'body'));
      } else {
        req.body = parsed.data;
      }
    }

    if (details.length > 0) {
      next(ApiError.validationError('Request validation failed', details));
      return;
    }

    next();
  };
}
