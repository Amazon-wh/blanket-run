"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notFoundMiddleware = notFoundMiddleware;
const ApiError_1 = require("../utils/ApiError");
function notFoundMiddleware(req, _res, next) {
    next(ApiError_1.ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}
//# sourceMappingURL=notFound.js.map