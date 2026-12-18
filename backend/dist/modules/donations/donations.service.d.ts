import type { AuthenticatedUser } from '../../types/common.types';
import type { InventoryService } from '../inventory/inventory.service';
import type { StockMovementRecord } from '../inventory/inventory.types';
import { DonationsRepository } from './donations.repository';
import type { CreateDonationInput, DonationRecord, UpdateDonationStatusInput, VerifyDonationInput } from './donations.types';
export declare class DonationsService {
    private readonly repo;
    private readonly inventoryService;
    constructor(repo: DonationsRepository, inventoryService: InventoryService);
    createDonation(user: AuthenticatedUser, input: CreateDonationInput): Promise<DonationRecord>;
    listMyDonations(user: AuthenticatedUser, limit: number, cursor?: string): Promise<{
        items: DonationRecord[];
        nextCursor?: string;
    }>;
    getDonationById(user: AuthenticatedUser, donationId: string): Promise<DonationRecord>;
    updateDonationStatus(user: AuthenticatedUser, donationId: string, input: UpdateDonationStatusInput): Promise<DonationRecord>;
    verifyDonation(user: AuthenticatedUser, donationId: string, input: VerifyDonationInput): Promise<{
        donation: DonationRecord;
        movements: StockMovementRecord[];
    }>;
}
