"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getMeHandler = getMeHandler;
const ApiError_1 = require("../../utils/ApiError");
const auth_service_1 = require("./auth.service");
function getMeHandler(req, res) {
    if (!req.user) {
        throw ApiError_1.ApiError.unauthorized('Authentication required');
    }
    const profile = auth_service_1.authService.getCurrentUserProfile(req.user);
    res.status(200).json({
        success: true,
        data: profile,
    });
}
//# sourceMappingURL=auth.controller.js.map