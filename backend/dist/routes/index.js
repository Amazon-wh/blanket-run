"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApiRouter = createApiRouter;
const express_1 = require("express");
const auth_routes_1 = require("../modules/auth/auth.routes");
const donations_repository_1 = require("../modules/donations/donations.repository");
const donations_routes_1 = require("../modules/donations/donations.routes");
const donations_service_1 = require("../modules/donations/donations.service");
const inventory_repository_1 = require("../modules/inventory/inventory.repository");
const inventory_routes_1 = require("../modules/inventory/inventory.routes");
const inventory_service_1 = require("../modules/inventory/inventory.service");
const shelters_repository_1 = require("../modules/shelters/shelters.repository");
const shelters_routes_1 = require("../modules/shelters/shelters.routes");
const shelters_service_1 = require("../modules/shelters/shelters.service");
const volunteers_repository_1 = require("../modules/volunteers/volunteers.repository");
const volunteers_routes_1 = require("../modules/volunteers/volunteers.routes");
const volunteers_service_1 = require("../modules/volunteers/volunteers.service");
function createApiRouter(options) {
    const router = (0, express_1.Router)();
    const inventoryService = new inventory_service_1.InventoryService(new inventory_repository_1.InventoryRepository(options?.dynamoRepository));
    const donationsService = new donations_service_1.DonationsService(new donations_repository_1.DonationsRepository(options?.dynamoRepository), inventoryService);
    const sheltersService = new shelters_service_1.SheltersService(new shelters_repository_1.SheltersRepository(options?.dynamoRepository));
    const volunteersService = new volunteers_service_1.VolunteersService(new volunteers_repository_1.VolunteersRepository(options?.dynamoRepository));
    router.get('/health', (_req, res) => {
        res.status(200).json({
            success: true,
            service: 'blanket-run-backend',
            status: 'healthy',
            timestamp: new Date().toISOString(),
        });
    });
    router.use('/auth', (0, auth_routes_1.createAuthRouter)(options?.tokenVerifier));
    router.use('/donations', (0, donations_routes_1.createDonationsRouter)(options?.tokenVerifier, donationsService));
    router.use('/centres', (0, inventory_routes_1.createCentresRouter)(options?.tokenVerifier, inventoryService));
    router.use('/shelters', (0, shelters_routes_1.createSheltersRouter)(options?.tokenVerifier, sheltersService));
    router.use('/requests', (0, shelters_routes_1.createRequestsRouter)(options?.tokenVerifier, sheltersService));
    router.use('/volunteers', (0, volunteers_routes_1.createVolunteersRouter)(options?.tokenVerifier, volunteersService));
    return router;
}
//# sourceMappingURL=index.js.map