import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError';
import type { VolunteersService } from './volunteers.service';
import type {
  UpdateVolunteerStatusInput,
  UpsertVolunteerProfileInput,
} from './volunteers.types';

export class VolunteersController {
  private readonly service: VolunteersService;

  constructor(service: VolunteersService) {
    this.service = service;
  }

  getMyProfile = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const profile = await this.service.getMyProfile(req.user);
    res.status(200).json({
      success: true,
      data: profile,
    });
  };

  getProfileById = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const profile = await this.service.getVolunteerProfileById(req.user, id);
    res.status(200).json({
      success: true,
      data: profile,
    });
  };

  upsertProfile = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const input = req.body as UpsertVolunteerProfileInput;
    const profile = await this.service.upsertProfile(req.user, input);
    res.status(200).json({
      success: true,
      data: profile,
    });
  };

  updateStatus = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const input = req.body as UpdateVolunteerStatusInput;
    const profile = await this.service.updateAvailability(req.user, input);
    res.status(200).json({
      success: true,
      data: profile,
    });
  };
}
