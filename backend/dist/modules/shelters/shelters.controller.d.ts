import type { Request, Response } from 'express';
import type { SheltersService } from './shelters.service';
export declare class SheltersController {
    private readonly service;
    constructor(service: SheltersService);
    registerShelter: (req: Request, res: Response) => Promise<void>;
    getShelterById: (req: Request, res: Response) => Promise<void>;
    createRequest: (req: Request, res: Response) => Promise<void>;
    listOpenRequests: (req: Request, res: Response) => Promise<void>;
    updateRequest: (req: Request, res: Response) => Promise<void>;
    cancelRequest: (req: Request, res: Response) => Promise<void>;
}
