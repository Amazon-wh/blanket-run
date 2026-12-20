import { Router, type Request, type Response } from 'express';
import type { DynamoRepository } from '../config/dynamodb';
import { createAdminRouter } from '../modules/admin/admin.routes';
import { AdminService } from '../modules/admin/admin.service';
import { createAuthRouter } from '../modules/auth/auth.routes';
import { DeliveryRepository } from '../modules/deliveries/delivery.repository';
import { createDeliveriesRouter } from '../modules/deliveries/delivery.routes';
import { DeliveryService } from '../modules/deliveries/delivery.service';
import { DonationsRepository } from '../modules/donations/donations.repository';
import { createDonationsRouter } from '../modules/donations/donations.routes';
import { DonationsService } from '../modules/donations/donations.service';
import { InventoryRepository } from '../modules/inventory/inventory.repository';
import { createCentresRouter } from '../modules/inventory/inventory.routes';
import { InventoryService } from '../modules/inventory/inventory.service';
import { ReservationRepository } from '../modules/reservations/reservation.repository';
import { createReservationsRouter } from '../modules/reservations/reservation.routes';
import { ReservationService } from '../modules/reservations/reservation.service';
import { SheltersRepository } from '../modules/shelters/shelters.repository';
import { createRequestsRouter, createSheltersRouter } from '../modules/shelters/shelters.routes';
import { SheltersService } from '../modules/shelters/shelters.service';
import { VolunteersRepository } from '../modules/volunteers/volunteers.repository';
import { createVolunteersRouter } from '../modules/volunteers/volunteers.routes';
import { VolunteersService } from '../modules/volunteers/volunteers.service';
import {
  DynamoBundleVerificationAdapter,
  type BundleVerificationPort,
} from '../services/bundleVerification';
import type { TokenVerifier } from '../services/tokenVerifier';

export interface ApiRouterOptions {
  tokenVerifier?: TokenVerifier;
  dynamoRepository?: DynamoRepository;
  bundlePort?: BundleVerificationPort;
}

export function createApiRouter(options?: ApiRouterOptions): Router {
  const router = Router();

  const inventoryService = new InventoryService(
    new InventoryRepository(options?.dynamoRepository),
  );
  const donationsService = new DonationsService(
    new DonationsRepository(options?.dynamoRepository),
    inventoryService,
  );
  const sheltersService = new SheltersService(
    new SheltersRepository(options?.dynamoRepository),
  );
  const volunteersService = new VolunteersService(
    new VolunteersRepository(options?.dynamoRepository),
  );
  const bundlePort =
    options?.bundlePort ?? new DynamoBundleVerificationAdapter(options?.dynamoRepository);
  const deliveryRepo = new DeliveryRepository(options?.dynamoRepository);
  const reservationService = new ReservationService({
    repo: new ReservationRepository(options?.dynamoRepository),
    inventoryService,
    sheltersService,
    volunteersService,
    deliveryPort: deliveryRepo,
    bundlePort,
  });
  const deliveryService = new DeliveryService({
    repo: deliveryRepo,
    reservationService,
    inventoryService,
    sheltersService,
    bundlePort,
  });

  const adminService = new AdminService(inventoryService, sheltersService);

  router.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      service: 'blanket-run-backend',
      status: 'healthy',
      timestamp: new Date().toISOString(),
    });
  });

  router.use('/auth', createAuthRouter(options?.tokenVerifier));
  router.use('/admin', createAdminRouter(options?.tokenVerifier, adminService));
  router.use('/donations', createDonationsRouter(options?.tokenVerifier, donationsService));
  router.use('/centres', createCentresRouter(options?.tokenVerifier, inventoryService));
  router.use('/shelters', createSheltersRouter(options?.tokenVerifier, sheltersService));
  router.use('/requests', createRequestsRouter(options?.tokenVerifier, sheltersService));
  router.use('/volunteers', createVolunteersRouter(options?.tokenVerifier, volunteersService));
  router.use('/reservations', createReservationsRouter(options?.tokenVerifier, reservationService));
  router.use('/deliveries', createDeliveriesRouter(options?.tokenVerifier, deliveryService));

  return router;
}
