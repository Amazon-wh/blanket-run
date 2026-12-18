"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validate = validate;
const ApiError_1 = require("../utils/ApiError");
function formatZodError(error, location) {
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
function validate(schemas) {
    return (req, _res, next) => {
        const details = [];
        if (schemas.params) {
            const parsed = schemas.params.safeParse(req.params);
            if (!parsed.success) {
                details.push(...formatZodError(parsed.error, 'params'));
            }
            else {
                req.params = parsed.data;
            }
        }
        if (schemas.query) {
            const parsed = schemas.query.safeParse(req.query);
            if (!parsed.success) {
                details.push(...formatZodError(parsed.error, 'query'));
            }
            else {
                req.query = parsed.data;
            }
        }
        if (schemas.body) {
            const parsed = schemas.body.safeParse(req.body);
            if (!parsed.success) {
                details.push(...formatZodError(parsed.error, 'body'));
            }
            else {
                req.body = parsed.data;
            }
        }
        if (details.length > 0) {
            next(ApiError_1.ApiError.validationError('Request validation failed', details));
            return;
        }
        next();
    };
}
//# sourceMappingURL=validate.js.map