"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAuthRouter = createAuthRouter;
const express_1 = require("express");
const authenticate_1 = require("../../middleware/authenticate");
const asyncHandler_1 = require("../../utils/asyncHandler");
const auth_controller_1 = require("./auth.controller");
function createAuthRouter(tokenVerifier) {
    const router = (0, express_1.Router)();
    router.get('/me', (0, authenticate_1.authenticate)(tokenVerifier), (0, asyncHandler_1.asyncHandler)(auth_controller_1.getMeHandler));
    return router;
}
//# sourceMappingURL=auth.routes.js.map