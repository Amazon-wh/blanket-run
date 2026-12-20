"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApiRouter = createApiRouter;
const express_1 = require("express");
const admin_routes_1 = require("../modules/admin/admin.routes");
const admin_service_1 = require("../modules/admin/admin.service");
const auth_routes_1 = require("../modules/auth/auth.routes");
const delivery_repository_1 = require("../modules/deliveries/delivery.repository");
const delivery_routes_1 = require("../modules/deliveries/delivery.routes");
const delivery_service_1 = require("../modules/deliveries/delivery.service");
const donations_repository_1 = require("../modules/donations/donations.repository");
const donations_routes_1 = require("../modules/donations/donations.routes");
const donations_service_1 = require("../modules/donations/donations.service");
const inventory_repository_1 = require("../modules/inventory/inventory.repository");
const inventory_routes_1 = require("../modules/inventory/inventory.routes");
const inventory_service_1 = require("../modules/inventory/inventory.service");
const reservation_repository_1 = require("../modules/reservations/reservation.repository");
const reservation_routes_1 = require("../modules/reservations/reservation.routes");
const reservation_service_1 = require("../modules/reservations/reservation.service");
const shelters_repository_1 = require("../modules/shelters/shelters.repository");
const shelters_routes_1 = require("../modules/shelters/shelters.routes");
const shelters_service_1 = require("../modules/shelters/shelters.service");
const volunteers_repository_1 = require("../modules/volunteers/volunteers.repository");
const volunteers_routes_1 = require("../modules/volunteers/volunteers.routes");
const volunteers_service_1 = require("../modules/volunteers/volunteers.service");
const bundleVerification_1 = require("../services/bundleVerification");
function createApiRouter(options) {
    const router = (0, express_1.Router)();
    const inventoryService = new inventory_service_1.InventoryService(new inventory_repository_1.InventoryRepository(options?.dynamoRepository));
    const donationsService = new donations_service_1.DonationsService(new donations_repository_1.DonationsRepository(options?.dynamoRepository), inventoryService);
    const sheltersService = new shelters_service_1.SheltersService(new shelters_repository_1.SheltersRepository(options?.dynamoRepository));
    const volunteersService = new volunteers_service_1.VolunteersService(new volunteers_repository_1.VolunteersRepository(options?.dynamoRepository));
    const bundlePort = options?.bundlePort ?? new bundleVerification_1.DynamoBundleVerificationAdapter(options?.dynamoRepository);
    const deliveryRepo = new delivery_repository_1.DeliveryRepository(options?.dynamoRepository);
    const reservationService = new reservation_service_1.ReservationService({
        repo: new reservation_repository_1.ReservationRepository(options?.dynamoRepository),
        inventoryService,
        sheltersService,
        volunteersService,
        deliveryPort: deliveryRepo,
        bundlePort,
    });
    const deliveryService = new delivery_service_1.DeliveryService({
        repo: deliveryRepo,
        reservationService,
        inventoryService,
        sheltersService,
        bundlePort,
    });
    const adminService = new admin_service_1.AdminService(inventoryService, sheltersService);
    router.get('/health', (_req, res) => {
        res.status(200).json({
            success: true,
            service: 'blanket-run-backend',
            status: 'healthy',
            timestamp: new Date().toISOString(),
        });
    });
    router.use('/auth', (0, auth_routes_1.createAuthRouter)(options?.tokenVerifier));
    router.use('/admin', (0, admin_routes_1.createAdminRouter)(options?.tokenVerifier, adminService));
    router.use('/donations', (0, donations_routes_1.createDonationsRouter)(options?.tokenVerifier, donationsService));
    router.use('/centres', (0, inventory_routes_1.createCentresRouter)(options?.tokenVerifier, inventoryService));
    router.use('/shelters', (0, shelters_routes_1.createSheltersRouter)(options?.tokenVerifier, sheltersService));
    router.use('/requests', (0, shelters_routes_1.createRequestsRouter)(options?.tokenVerifier, sheltersService));
    router.use('/volunteers', (0, volunteers_routes_1.createVolunteersRouter)(options?.tokenVerifier, volunteersService));
    router.use('/reservations', (0, reservation_routes_1.createReservationsRouter)(options?.tokenVerifier, reservationService));
    router.use('/deliveries', (0, delivery_routes_1.createDeliveriesRouter)(options?.tokenVerifier, deliveryService));
    return router;
}
//# sourceMappingURL=index.js.map