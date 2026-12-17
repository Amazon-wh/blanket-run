import type { RequestHandler } from 'express';
import { type ZodTypeAny } from 'zod';
export interface ValidationSchemas {
    body?: ZodTypeAny;
    query?: ZodTypeAny;
    params?: ZodTypeAny;
}
/**
 * Validates request `body`, `query`, and/or `params` against Zod schemas
 * before the controller executes. Rejects invalid inputs with HTTP 422 VALIDATION_ERROR.
 */
export declare function validate(schemas: ValidationSchemas): RequestHandler;
