import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { DynamoRepository } from '../../config/dynamodb';
import type { ItemType, RequestStatus, RequestUrgency } from '../../types/common.types';
import type { RequestLineItem, ShelterProfile, ShelterRequestRecord } from './shelters.types';
type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];
export declare class SheltersRepository {
    private readonly db;
    constructor(db?: DynamoRepository);
    createShelter(shelter: ShelterProfile): Promise<void>;
    getShelterById(shelterId: string): Promise<ShelterProfile | null>;
    createRequest(request: ShelterRequestRecord): Promise<void>;
    getRequestById(requestId: string): Promise<ShelterRequestRecord | null>;
    queryOpenRequestsByUrgency(params: {
        urgency: RequestUrgency;
        itemType?: ItemType;
        limit: number;
        exclusiveStartKey?: Record<string, unknown>;
    }): Promise<{
        items: ShelterRequestRecord[];
        lastEvaluatedKey?: Record<string, unknown>;
    }>;
    updateRequest(params: {
        shelterId: string;
        requestId: string;
        expectedStatus: RequestStatus;
        expectedUpdatedAt: string;
        items: RequestLineItem[];
        itemTypes: ItemType[];
        urgency: RequestUrgency;
        notes?: string;
        createdAt: string;
        updatedAt: string;
        keepInOpenIndex: boolean;
    }): Promise<void>;
    cancelRequest(params: {
        shelterId: string;
        requestId: string;
        expectedStatus: RequestStatus;
        cancelledBy: string;
        cancelledAt: string;
        reason?: string;
    }): Promise<void>;
    buildRequestStateUpdateTransactItem(params: {
        shelterId: string;
        requestId: string;
        expectedStatus: RequestStatus;
        expectedUpdatedAt: string;
        nextStatus: RequestStatus;
        items: RequestLineItem[];
        urgency: RequestUrgency;
        createdAt: string;
        updatedAt: string;
        keepInOpenIndex: boolean;
    }): TransactItem;
}
export {};
