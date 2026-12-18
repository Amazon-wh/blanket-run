import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError';
import type { DonationsService } from './donations.service';
import type {
  CreateDonationInput,
  UpdateDonationStatusInput,
  VerifyDonationInput,
} from './donations.types';

export class DonationsController {
  private readonly service: DonationsService;

  constructor(service: DonationsService) {
    this.service = service;
  }

  createDonation = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const input = req.body as CreateDonationInput;
    const donation = await this.service.createDonation(req.user, input);
    res.status(201).json({
      success: true,
      data: donation,
    });
  };

  listMyDonations = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const query = req.query as unknown as { limit: number; cursor?: string };
    const result = await this.service.listMyDonations(req.user, query.limit, query.cursor);
    res.status(200).json({
      success: true,
      data: result.items,
      ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}),
    });
  };

  getDonationById = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const donation = await this.service.getDonationById(req.user, id);
    res.status(200).json({
      success: true,
      data: donation,
    });
  };

  verifyDonation = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const input = req.body as VerifyDonationInput;
    const result = await this.service.verifyDonation(req.user, id, input);
    res.status(200).json({
      success: true,
      data: result,
    });
  };

  updateDonationStatus = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const input = req.body as UpdateDonationStatusInput;
    const donation = await this.service.updateDonationStatus(req.user, id, input);
    res.status(200).json({
      success: true,
      data: donation,
    });
  };
}
