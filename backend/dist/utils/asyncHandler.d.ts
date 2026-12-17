import type { NextFunction, Request, RequestHandler, Response } from 'express';
/**
 * Wraps an async Express route handler and forwards any rejected promise
 * to Express's centralized error handling middleware.
 */
export declare function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown): RequestHandler;
