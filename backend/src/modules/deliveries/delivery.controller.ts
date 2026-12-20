import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError';
import type { DeliveryService } from './delivery.service';
import type { CompleteDeliveryInput, PickupDeliveryInput } from './delivery.types';

export class DeliveryController {
  private readonly service: DeliveryService;

  constructor(service: DeliveryService) {
    this.service = service;
  }

  pickupDelivery = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const input = (req.body ?? {}) as PickupDeliveryInput;
    const delivery = await this.service.pickupDelivery(req.user, id, input);
    res.status(200).json({
      success: true,
      data: delivery,
    });
  };

  completeDelivery = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const input = req.body as CompleteDeliveryInput;
    const delivery = await this.service.completeDelivery(req.user, id, input);
    res.status(200).json({
      success: true,
      data: delivery,
    });
  };
}
