"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSheltersRouter = createSheltersRouter;
exports.createRequestsRouter = createRequestsRouter;
const express_1 = require("express");
const authenticate_1 = require("../../middleware/authenticate");
const authorize_1 = require("../../middleware/authorize");
const validate_1 = require("../../middleware/validate");
const asyncHandler_1 = require("../../utils/asyncHandler");
const validation_1 = require("../../utils/validation");
const shelters_controller_1 = require("./shelters.controller");
const shelters_schemas_1 = require("./shelters.schemas");
const shelters_service_1 = require("./shelters.service");
function createSheltersRouter(tokenVerifier, sheltersService = new shelters_service_1.SheltersService()) {
    const router = (0, express_1.Router)();
    const controller = new shelters_controller_1.SheltersController(sheltersService);
    router.post('/', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('ADMIN', 'SHELTER_OPERATOR'), (0, validate_1.validate)({ body: shelters_schemas_1.createShelterSchema }), (0, asyncHandler_1.asyncHandler)(controller.registerShelter));
    router.get('/:id', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('ADMIN', 'SHELTER_OPERATOR'), (0, validate_1.validate)({ params: validation_1.idParamSchema }), (0, asyncHandler_1.asyncHandler)(controller.getShelterById));
    router.post('/:id/requests', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('SHELTER_OPERATOR'), (0, validate_1.validate)({ params: validation_1.idParamSchema, body: shelters_schemas_1.createRequestSchema }), (0, asyncHandler_1.asyncHandler)(controller.createRequest));
    return router;
}
function createRequestsRouter(tokenVerifier, sheltersService = new shelters_service_1.SheltersService()) {
    const router = (0, express_1.Router)();
    const controller = new shelters_controller_1.SheltersController(sheltersService);
    router.get('/open', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('CENTRE_OPERATOR', 'SHELTER_OPERATOR', 'VOLUNTEER', 'ADMIN'), (0, validate_1.validate)({ query: shelters_schemas_1.openRequestsQuerySchema }), (0, asyncHandler_1.asyncHandler)(controller.listOpenRequests));
    router.patch('/:id', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('SHELTER_OPERATOR', 'ADMIN'), (0, validate_1.validate)({ params: validation_1.idParamSchema, body: shelters_schemas_1.updateRequestSchema }), (0, asyncHandler_1.asyncHandler)(controller.updateRequest));
    router.post('/:id/cancel', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('SHELTER_OPERATOR', 'ADMIN'), (0, validate_1.validate)({ params: validation_1.idParamSchema, body: shelters_schemas_1.cancelRequestSchema }), (0, asyncHandler_1.asyncHandler)(controller.cancelRequest));
    return router;
}
//# sourceMappingURL=shelters.routes.js.map