import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { idParamSchema, paginationQuerySchema } from '../../utils/validation';
import { InventoryService } from '../inventory/inventory.service';
import { DonationsController } from './donations.controller';
import { DonationsRepository } from './donations.repository';
import {
  createDonationSchema,
  updateDonationStatusSchema,
  verifyDonationSchema,
} from './donations.schemas';
import { DonationsService } from './donations.service';
import { createUploadUrlSchema } from './uploads.schemas';
import { DonationUploadService } from './uploads.service';

export function createDonationsRouter(
  tokenVerifier?: TokenVerifier,
  donationsService?: DonationsService,
  uploadService?: DonationUploadService,
): Router {
  const router = Router();
  const activeUploadService = uploadService ?? new DonationUploadService();
  const service =
    donationsService ??
    new DonationsService(new DonationsRepository(), new InventoryService(), activeUploadService);
  const controller = new DonationsController(service, activeUploadService);

  router.post(
    '/upload-url',
    authenticate(tokenVerifier),
    authorize('DONOR'),
    validate({ body: createUploadUrlSchema }),
    asyncHandler(controller.createUploadUrl),
  );

  router.post(
    '/',
    authenticate(tokenVerifier),
    authorize('DONOR'),
    validate({ body: createDonationSchema }),
    asyncHandler(controller.createDonation),
  );

  router.get(
    '/my',
    authenticate(tokenVerifier),
    authorize('DONOR'),
    validate({ query: paginationQuerySchema }),
    asyncHandler(controller.listMyDonations),
  );

  router.get(
    '/:id',
    authenticate(tokenVerifier),
    authorize('DONOR', 'CENTRE_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema }),
    asyncHandler(controller.getDonationById),
  );

  router.post(
    '/:id/verify',
    authenticate(tokenVerifier),
    authorize('CENTRE_OPERATOR', 'ADMIN'),
    validate({ params: idParamSchema, body: verifyDonationSchema }),
    asyncHandler(controller.verifyDonation),
  );

  router.patch(
    '/:id/status',
    authenticate(tokenVerifier),
    authorize('DONOR', 'CENTRE_OPERATOR', 'VOLUNTEER', 'ADMIN'),
    validate({ params: idParamSchema, body: updateDonationStatusSchema }),
    asyncHandler(controller.updateDonationStatus),
  );

  return router;
}
