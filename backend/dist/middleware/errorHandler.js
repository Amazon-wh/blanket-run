"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorHandler = errorHandler;
const ApiError_1 = require("../utils/ApiError");
const logger_1 = require("../utils/logger");
function isMalformedJsonError(err) {
    if (!(err instanceof SyntaxError)) {
        return false;
    }
    const typed = err;
    return typed.type === 'entity.parse.failed' || typed.status === 400;
}
function isPayloadTooLargeError(err) {
    if (typeof err !== 'object' || err === null) {
        return false;
    }
    const typed = err;
    return typed.type === 'entity.too.large' || typed.status === 413;
}
function errorHandler(err, req, res, _next) {
    const requestId = req.requestId;
    if (err instanceof ApiError_1.ApiError) {
        if (err.statusCode >= 500) {
            logger_1.logger.error('Operational server error', {
                requestId,
                code: err.code,
                statusCode: err.statusCode,
                path: req.originalUrl,
                method: req.method,
                message: err.message,
            });
        }
        else {
            logger_1.logger.warn('API error response', {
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
        logger_1.logger.warn('Malformed JSON request body', {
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
        logger_1.logger.warn('Request payload too large', {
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
    logger_1.logger.error('Unhandled unexpected error', {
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
//# sourceMappingURL=errorHandler.js.map