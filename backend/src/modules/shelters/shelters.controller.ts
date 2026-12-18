import type { Request, Response } from 'express';
import type { ItemType, RequestUrgency } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import type { SheltersService } from './shelters.service';
import type {
  CancelRequestInput,
  CreateRequestInput,
  CreateShelterInput,
  UpdateRequestInput,
} from './shelters.types';

export class SheltersController {
  private readonly service: SheltersService;

  constructor(service: SheltersService) {
    this.service = service;
  }

  registerShelter = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const input = req.body as CreateShelterInput;
    const shelter = await this.service.registerShelter(req.user, input);
    res.status(201).json({
      success: true,
      data: shelter,
    });
  };

  getShelterById = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const shelter = await this.service.getShelterById(req.user, id);
    res.status(200).json({
      success: true,
      data: shelter,
    });
  };

  createRequest = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const input = req.body as CreateRequestInput;
    const created = await this.service.createRequest(req.user, id, input);
    res.status(201).json({
      success: true,
      data: created,
    });
  };

  listOpenRequests = async (req: Request, res: Response): Promise<void> => {
    const query = req.query as unknown as {
      limit: number;
      cursor?: string;
      urgency?: RequestUrgency;
      itemType?: ItemType;
    };
    const result = await this.service.listOpenRequests(query);
    res.status(200).json({
      success: true,
      data: result.items,
      ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}),
    });
  };

  updateRequest = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const input = req.body as UpdateRequestInput;
    const updated = await this.service.updateRequest(req.user, id, input);
    res.status(200).json({
      success: true,
      data: updated,
    });
  };

  cancelRequest = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const input = (req.body ?? {}) as CancelRequestInput;
    const cancelled = await this.service.cancelRequest(req.user, id, input);
    res.status(200).json({
      success: true,
      data: cancelled,
    });
  };
}
