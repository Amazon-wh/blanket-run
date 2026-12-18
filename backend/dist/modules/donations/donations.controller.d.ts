import type { Request, Response } from 'express';
import type { DonationsService } from './donations.service';
export declare class DonationsController {
    private readonly service;
    constructor(service: DonationsService);
    createDonation: (req: Request, res: Response) => Promise<void>;
    listMyDonations: (req: Request, res: Response) => Promise<void>;
    getDonationById: (req: Request, res: Response) => Promise<void>;
    verifyDonation: (req: Request, res: Response) => Promise<void>;
    updateDonationStatus: (req: Request, res: Response) => Promise<void>;
}
