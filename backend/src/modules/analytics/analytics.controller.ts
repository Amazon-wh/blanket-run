import type { Request, Response } from 'express';
import type { AnalyticsService } from './analytics.service';

export class AnalyticsController {
  constructor(private readonly service: AnalyticsService) {}

  getSnapshot = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ success: true, data: await this.service.getSnapshot() });
  };

  getHeatmap = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ success: true, data: await this.service.getHeatmap() });
  };
}

