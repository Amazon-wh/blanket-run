"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createDonationsRouter = createDonationsRouter;
const express_1 = require("express");
const authenticate_1 = require("../../middleware/authenticate");
const authorize_1 = require("../../middleware/authorize");
const validate_1 = require("../../middleware/validate");
const asyncHandler_1 = require("../../utils/asyncHandler");
const validation_1 = require("../../utils/validation");
const inventory_service_1 = require("../inventory/inventory.service");
const donations_controller_1 = require("./donations.controller");
const donations_repository_1 = require("./donations.repository");
const donations_schemas_1 = require("./donations.schemas");
const donations_service_1 = require("./donations.service");
function createDonationsRouter(tokenVerifier, donationsService) {
    const router = (0, express_1.Router)();
    const service = donationsService ?? new donations_service_1.DonationsService(new donations_repository_1.DonationsRepository(), new inventory_service_1.InventoryService());
    const controller = new donations_controller_1.DonationsController(service);
    router.post('/', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('DONOR'), (0, validate_1.validate)({ body: donations_schemas_1.createDonationSchema }), (0, asyncHandler_1.asyncHandler)(controller.createDonation));
    router.get('/my', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('DONOR'), (0, validate_1.validate)({ query: validation_1.paginationQuerySchema }), (0, asyncHandler_1.asyncHandler)(controller.listMyDonations));
    router.get('/:id', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('DONOR', 'CENTRE_OPERATOR', 'ADMIN'), (0, validate_1.validate)({ params: validation_1.idParamSchema }), (0, asyncHandler_1.asyncHandler)(controller.getDonationById));
    router.post('/:id/verify', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('CENTRE_OPERATOR', 'ADMIN'), (0, validate_1.validate)({ params: validation_1.idParamSchema, body: donations_schemas_1.verifyDonationSchema }), (0, asyncHandler_1.asyncHandler)(controller.verifyDonation));
    router.patch('/:id/status', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('DONOR', 'CENTRE_OPERATOR', 'VOLUNTEER', 'ADMIN'), (0, validate_1.validate)({ params: validation_1.idParamSchema, body: donations_schemas_1.updateDonationStatusSchema }), (0, asyncHandler_1.asyncHandler)(controller.updateDonationStatus));
    return router;
}
//# sourceMappingURL=donations.routes.js.map