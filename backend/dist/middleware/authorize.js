"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authorize = authorize;
const ApiError_1 = require("../utils/ApiError");
/**
 * Enforces role-based access control on an already-authenticated request.
 * Must be registered after `authenticate()`.
 */
function authorize(...allowedRoles) {
    return (req, _res, next) => {
        if (!req.user) {
            next(ApiError_1.ApiError.unauthorized('Authentication required'));
            return;
        }
        if (allowedRoles.length === 0 || !allowedRoles.includes(req.user.role)) {
            next(ApiError_1.ApiError.forbidden('You do not have permission to perform this action'));
            return;
        }
        next();
    };
}
//# sourceMappingURL=authorize.js.map