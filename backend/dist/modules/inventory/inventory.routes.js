"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCentresRouter = createCentresRouter;
const express_1 = require("express");
const authenticate_1 = require("../../middleware/authenticate");
const authorize_1 = require("../../middleware/authorize");
const validate_1 = require("../../middleware/validate");
const asyncHandler_1 = require("../../utils/asyncHandler");
const validation_1 = require("../../utils/validation");
const inventory_controller_1 = require("./inventory.controller");
const inventory_schemas_1 = require("./inventory.schemas");
const inventory_service_1 = require("./inventory.service");
function createCentresRouter(tokenVerifier, inventoryService = new inventory_service_1.InventoryService()) {
    const router = (0, express_1.Router)();
    const controller = new inventory_controller_1.InventoryController(inventoryService);
    router.get('/', (0, authenticate_1.authenticate)(tokenVerifier), (0, validate_1.validate)({ query: validation_1.paginationQuerySchema }), (0, asyncHandler_1.asyncHandler)(controller.listCentres));
    router.get('/:id/inventory', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('CENTRE_OPERATOR', 'ADMIN'), (0, validate_1.validate)({ params: validation_1.idParamSchema }), (0, asyncHandler_1.asyncHandler)(controller.getCentreInventory));
    router.post('/:id/stock', (0, authenticate_1.authenticate)(tokenVerifier), (0, authorize_1.authorize)('CENTRE_OPERATOR', 'ADMIN'), (0, validate_1.validate)({ params: validation_1.idParamSchema, body: inventory_schemas_1.addStockSchema }), (0, asyncHandler_1.asyncHandler)(controller.addStock));
    return router;
}
//# sourceMappingURL=inventory.routes.js.map