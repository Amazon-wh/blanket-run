import type { Request, Response } from 'express';
import type { InventoryService } from './inventory.service';
export declare class InventoryController {
    private readonly service;
    constructor(service: InventoryService);
    listCentres: (req: Request, res: Response) => Promise<void>;
    getCentreInventory: (req: Request, res: Response) => Promise<void>;
    addStock: (req: Request, res: Response) => Promise<void>;
}
