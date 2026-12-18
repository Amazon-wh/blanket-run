import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DynamoRepository } from '../../config/dynamodb';
import type { DonationStatus } from '../../types/common.types';
import type { DonationItem, DonationRecord } from './donations.types';
type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];
export declare class DonationsRepository {
    private readonly db;
    constructor(db?: DynamoRepository);
    createDonation(record: DonationRecord, eventId: string, actorId: string): Promise<void>;
    getDonationById(donationId: string): Promise<DonationRecord | null>;
    listDonationsByDonor(donorId: string, limit: number, exclusiveStartKey?: Record<string, unknown>): Promise<{
        items: DonationRecord[];
        lastEvaluatedKey?: Record<string, unknown>;
    }>;
    transitionStatus(params: {
        donationId: string;
        expectedStatus: DonationStatus;
        nextStatus: DonationStatus;
        actorId: string;
        eventId: string;
        timestamp: string;
        centerId?: string;
        reason?: string;
    }): Promise<void>;
    executeVerificationTransaction(params: {
        donationId: string;
        expectedStatus: DonationStatus;
        nextStatus: 'ADDED_TO_INVENTORY' | 'REJECTED';
        centerId: string;
        verifiedBy: string;
        timestamp: string;
        eventId: string;
        acceptedItems: DonationItem[];
        rejectedItems: Array<{
            itemType: string;
            quantity: number;
            reason?: string;
        }>;
        verificationNotes?: string;
        extraTransactItems: TransactItem[];
    }): Promise<void>;
}
export {};
