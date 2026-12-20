import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError';
import type { ReservationService } from './reservation.service';
import type { CancelReservationInput, CreateReservationInput } from './reservation.types';

export class ReservationController {
  private readonly service: ReservationService;

  constructor(service: ReservationService) {
    this.service = service;
  }

  createReservation = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const idempotencyKey = req.header('idempotency-key');
    const input = req.body as CreateReservationInput;
    const reservation = await this.service.createReservation(req.user, idempotencyKey, input);
    res.status(201).json({
      success: true,
      data: reservation,
    });
  };

  confirmReservation = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const reservation = await this.service.confirmReservation(req.user, id);
    res.status(200).json({
      success: true,
      data: reservation,
    });
  };

  cancelReservation = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const input = (req.body ?? {}) as CancelReservationInput;
    const reservation = await this.service.cancelReservation(req.user, id, input);
    res.status(200).json({
      success: true,
      data: reservation,
    });
  };
}
