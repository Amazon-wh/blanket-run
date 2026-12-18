import type { Request, Response } from 'express';
import type { VolunteersService } from './volunteers.service';
export declare class VolunteersController {
    private readonly service;
    constructor(service: VolunteersService);
    getMyProfile: (req: Request, res: Response) => Promise<void>;
    getProfileById: (req: Request, res: Response) => Promise<void>;
    upsertProfile: (req: Request, res: Response) => Promise<void>;
    updateStatus: (req: Request, res: Response) => Promise<void>;
}
