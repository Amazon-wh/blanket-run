"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createVolunteersRouter = createVolunteersRouter;
const express_1 = require("express");
const authenticate_1 = require("../../middleware/authenticate");
const authorize_1 = require("../../middleware/authorize");
const validate_1 = require("../../middleware/validate");
const asyncHandler_1 = require("../../utils/asyncHandler");
const validation_1 = require("../../utils/validation");
const volunteers_controller_1 = require("./volunteers.controller");
const volunteers_schemas_1 = require("./volunteers.schemas");
const volunteers_service_1 = require("./volunteers.service");
function createVolunteersRouter(tokenVerifier, volunteersService = new volunteers_service_1.VolunteersService()) {
    const router = (0, express_1.Router)();
    const controller = new volunteers_controller_1.VolunteersController(volunteersService);
    router.get('/me', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('VOLUNTEER'), (0, asyncHandler_1.asyncHandler)(controller.getMyProfile));
    router.put('/profile', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('VOLUNTEER'), (0, validate_1.validate)({ body: volunteers_schemas_1.upsertVolunteerProfileSchema }), (0, asyncHandler_1.asyncHandler)(controller.upsertProfile));
    router.patch('/status', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('VOLUNTEER'), (0, validate_1.validate)({ body: volunteers_schemas_1.updateVolunteerStatusSchema }), (0, asyncHandler_1.asyncHandler)(controller.updateStatus));
    router.get('/:id', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('VOLUNTEER', 'ADMIN'), (0, validate_1.validate)({ params: validation_1.idParamSchema }), (0, asyncHandler_1.asyncHandler)(controller.getProfileById));
    return router;
}
//# sourceMappingURL=volunteers.routes.js.map