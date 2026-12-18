import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError';
import type { InventoryService } from './inventory.service';
import type { AddStockInput } from './inventory.types';

export class InventoryController {
  private readonly service: InventoryService;

  constructor(service: InventoryService) {
    this.service = service;
  }

  listCentres = async (req: Request, res: Response): Promise<void> => {
    const query = req.query as unknown as { limit: number; cursor?: string };
    const result = await this.service.listCentres(query.limit, query.cursor);
    res.status(200).json({
      success: true,
      data: result.items,
      ...(result.nextCursor ? { nextCursor: result.nextCursor } : {}),
    });
  };

  getCentreInventory = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const result = await this.service.getCentreInventory(req.user, id);
    res.status(200).json({
      success: true,
      data: result,
    });
  };

  addStock = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required');
    }
    const { id } = req.params as { id: string };
    const input = req.body as AddStockInput;
    const result = await this.service.addStock(req.user, id, input);
    res.status(201).json({
      success: true,
      data: result,
    });
  };
}
