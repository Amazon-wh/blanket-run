export type ErrorCode = 'BAD_REQUEST' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'INSUFFICIENT_INVENTORY' | 'ALREADY_SCANNED' | 'STATE_CONFLICT' | 'VALIDATION_ERROR' | 'TOO_MANY_REQUESTS' | 'INTERNAL_SERVER_ERROR';
export type ConflictCode = 'CONFLICT' | 'INSUFFICIENT_INVENTORY' | 'ALREADY_SCANNED' | 'STATE_CONFLICT';
export declare class ApiError extends Error {
    readonly statusCode: number;
    readonly code: ErrorCode;
    readonly details?: unknown;
    readonly isOperational: boolean;
    constructor(statusCode: number, code: ErrorCode, message: string, details?: unknown, isOperational?: boolean);
    static badRequest(message?: string, details?: unknown): ApiError;
    static unauthorized(message?: string): ApiError;
    static forbidden(message?: string): ApiError;
    static notFound(message?: string): ApiError;
    static conflict(message?: string, code?: ConflictCode, details?: unknown): ApiError;
    static validationError(message?: string, details?: unknown): ApiError;
    static tooManyRequests(message?: string): ApiError;
    static internal(message?: string): ApiError;
}
