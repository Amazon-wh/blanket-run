import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError';
import type { BundlesService } from './bundles.service';
import type { CreateBundleInput } from './bundles.types';

export class BundlesController {
  private readonly service: BundlesService;

  constructor(service: BundlesService) {
    this.service = service;
  }

  createBundle = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const input = req.body as CreateBundleInput;
    const bundle = await this.service.createBundle(req.user, input);
    res.status(201).json({
      success: true,
      data: bundle,
    });
  };

  listCentreBundles = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const query = req.query as unknown as { limit: number; cursor?: string };
    const result = await this.service.listCentreBundles(req.user, id, query.limit, query.cursor);
    res.status(200).json({
      success: true,
      data: result.items,
      ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}),
    });
  };
}
