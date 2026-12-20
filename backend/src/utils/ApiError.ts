export type ErrorCode =
  | 'BAD_REQUEST'
  | 'INVALID_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RESERVATION_NOT_FOUND'
  | 'DELIVERY_NOT_FOUND'
  | 'CONFLICT'
  | 'INSUFFICIENT_INVENTORY'
  | 'ALREADY_SCANNED'
  | 'STATE_CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'VALIDATION_ERROR'
  | 'TOO_MANY_REQUESTS'
  | 'INTERNAL_SERVER_ERROR';

export type ConflictCode =
  | 'CONFLICT'
  | 'INSUFFICIENT_INVENTORY'
  | 'ALREADY_SCANNED'
  | 'STATE_CONFLICT'
  | 'IDEMPOTENCY_CONFLICT';

export type NotFoundCode = 'NOT_FOUND' | 'RESERVATION_NOT_FOUND' | 'DELIVERY_NOT_FOUND';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details?: unknown,
    isOperational = true,
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message = 'Bad request', details?: unknown): ApiError {
    return new ApiError(400, 'BAD_REQUEST', message, details);
  }

  static invalidRequest(message = 'Invalid request', details?: unknown): ApiError {
    return new ApiError(400, 'INVALID_REQUEST', message, details);
  }

  static unauthorized(message = 'Authentication required'): ApiError {
    return new ApiError(401, 'UNAUTHORIZED', message);
  }

  static forbidden(message = 'You do not have permission to perform this action'): ApiError {
    return new ApiError(403, 'FORBIDDEN', message);
  }

  static notFound(
    message = 'Resource not found',
    code: NotFoundCode = 'NOT_FOUND',
  ): ApiError {
    return new ApiError(404, code, message);
  }

  static conflict(
    message = 'Resource state conflict',
    code: ConflictCode = 'CONFLICT',
    details?: unknown,
  ): ApiError {
    return new ApiError(409, code, message, details);
  }

  static validationError(message = 'Validation failed', details?: unknown): ApiError {
    return new ApiError(422, 'VALIDATION_ERROR', message, details);
  }

  static tooManyRequests(message = 'Too many requests'): ApiError {
    return new ApiError(429, 'TOO_MANY_REQUESTS', message);
  }

  static internal(message = 'An unexpected internal server error occurred'): ApiError {
    return new ApiError(500, 'INTERNAL_SERVER_ERROR', message, undefined, false);
  }
}
