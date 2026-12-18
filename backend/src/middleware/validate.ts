
import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { ApiError } from '../utils/ApiError.js';

export function validate(schema: ZodType): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse({
      body: req.body,
      params: req.params,
      query: req.query,
    });

    if (!result.success) {
      next(
        ApiError.badRequest('Request validation failed'),
      );
      return;
    }

    const validated = result.data as {
      body?: unknown;
      params?: unknown;
      query?: unknown;
    };

    if (validated.body !== undefined) {
      req.body = validated.body;
    }

    if (validated.params !== undefined) {
      req.params = validated.params as typeof req.params;
    }

    res.locals.validatedQuery = validated.query;

    next();
  };
}
