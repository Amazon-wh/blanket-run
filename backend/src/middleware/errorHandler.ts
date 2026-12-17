import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/ApiError';
import { logger } from '../utils/logger';

interface ExpressBodyParserError extends SyntaxError {
  status?: number;
  type?: string;
}

function isMalformedJsonError(err: unknown): err is ExpressBodyParserError {
  if (!(err instanceof SyntaxError)) {
    return false;
  }
  const typed = err as ExpressBodyParserError;
  return typed.type === 'entity.parse.failed' || typed.status === 400;
}

function isPayloadTooLargeError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const typed = err as { type?: string; status?: number };
  return typed.type === 'entity.too.large' || typed.status === 413;
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId;

  if (err instanceof ApiError) {
    if (err.statusCode >= 500) {
      logger.error('Operational server error', {
        requestId,
        code: err.code,
        statusCode: err.statusCode,
        path: req.originalUrl,
        method: req.method,
        message: err.message,
      });
    } else {
      logger.warn('API error response', {
        requestId,
        code: err.code,
        statusCode: err.statusCode,
        path: req.originalUrl,
        method: req.method,
      });
    }

    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (isMalformedJsonError(err)) {
    logger.warn('Malformed JSON request body', {
      requestId,
      path: req.originalUrl,
      method: req.method,
    });
    res.status(400).json({
      error: {
        code: 'BAD_REQUEST',
        message: 'Malformed JSON in request body',
      },
    });
    return;
  }

  if (isPayloadTooLargeError(err)) {
    logger.warn('Request payload too large', {
      requestId,
      path: req.originalUrl,
      method: req.method,
    });
    res.status(400).json({
      error: {
        code: 'BAD_REQUEST',
        message: 'Request payload exceeds maximum allowed size',
      },
    });
    return;
  }

  logger.error('Unhandled unexpected error', {
    requestId,
    path: req.originalUrl,
    method: req.method,
    errorName: err instanceof Error ? err.name : 'UnknownError',
    errorMessage: err instanceof Error ? err.message : String(err),
  });

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal server error occurred',
    },
  });
}
