import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError';
import type { AdminService } from './admin.service';

export class AdminController {
  private readonly service: AdminService;

  constructor(service: AdminService) {
    this.service = service;
  }

  getMapData = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const data = await this.service.getMapData(req.user);
    res.status(200).json({
      success: true,
      data,
    });
  };
}
