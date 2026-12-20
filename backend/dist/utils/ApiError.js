"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiError = void 0;
class ApiError extends Error {
    statusCode;
    code;
    details;
    isOperational;
    constructor(statusCode, code, message, details, isOperational = true) {
        super(message);
        this.name = 'ApiError';
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        this.isOperational = isOperational;
        Object.setPrototypeOf(this, new.target.prototype);
        Error.captureStackTrace(this, this.constructor);
    }
    static badRequest(message = 'Bad request', details) {
        return new ApiError(400, 'BAD_REQUEST', message, details);
    }
    static invalidRequest(message = 'Invalid request', details) {
        return new ApiError(400, 'INVALID_REQUEST', message, details);
    }
    static unauthorized(message = 'Authentication required') {
        return new ApiError(401, 'UNAUTHORIZED', message);
    }
    static forbidden(message = 'You do not have permission to perform this action') {
        return new ApiError(403, 'FORBIDDEN', message);
    }
    static notFound(message = 'Resource not found', code = 'NOT_FOUND') {
        return new ApiError(404, code, message);
    }
    static conflict(message = 'Resource state conflict', code = 'CONFLICT', details) {
        return new ApiError(409, code, message, details);
    }
    static validationError(message = 'Validation failed', details) {
        return new ApiError(422, 'VALIDATION_ERROR', message, details);
    }
    static tooManyRequests(message = 'Too many requests') {
        return new ApiError(429, 'TOO_MANY_REQUESTS', message);
    }
    static internal(message = 'An unexpected internal server error occurred') {
        return new ApiError(500, 'INTERNAL_SERVER_ERROR', message, undefined, false);
    }
}
exports.ApiError = ApiError;
//# sourceMappingURL=ApiError.js.map