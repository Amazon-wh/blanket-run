import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import type { TokenVerifier } from '../../services/tokenVerifier';
import { asyncHandler } from '../../utils/asyncHandler';
import { idParamSchema } from '../../utils/validation';
import { ReservationController } from './reservation.controller';
import { cancelReservationSchema, createReservationSchema } from './reservation.schema';
import type { ReservationService } from './reservation.service';

export function createReservationsRouter(
  tokenVerifier: TokenVerifier | undefined,
  reservationService: ReservationService,
): Router {
  const router = Router();
  const controller = new ReservationController(reservationService);

  router.post(
    '/',
    authenticate(tokenVerifier),
    authorize('VOLUNTEER', 'ADMIN'),
    validate({ body: createReservationSchema }),
    asyncHandler(controller.createReservation),
  );

  router.post(
    '/:id/confirm',
    authenticate(tokenVerifier),
    authorize('VOLUNTEER', 'ADMIN'),
    validate({ params: idParamSchema }),
    asyncHandler(controller.confirmReservation),
  );

  router.post(
    '/:id/cancel',
    authenticate(tokenVerifier),
    authorize('VOLUNTEER', 'ADMIN'),
    validate({ params: idParamSchema, body: cancelReservationSchema }),
    asyncHandler(controller.cancelReservation),
  );

  return router;
}
