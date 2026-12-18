import { type AuthenticatedUser, type ItemType, type RequestUrgency } from '../../types/common.types';
import { SheltersRepository } from './shelters.repository';
import type { CancelRequestInput, CreateRequestInput, CreateShelterInput, ShelterProfile, ShelterRequestRecord, UpdateRequestInput } from './shelters.types';
export declare class SheltersService {
    private readonly repo;
    constructor(repo?: SheltersRepository);
    private assertShelterAccess;
    registerShelter(user: AuthenticatedUser, input: CreateShelterInput): Promise<ShelterProfile>;
    getShelterById(user: AuthenticatedUser, shelterId: string): Promise<ShelterProfile>;
    createRequest(user: AuthenticatedUser, shelterId: string, input: CreateRequestInput): Promise<ShelterRequestRecord>;
    listOpenRequests(params: {
        limit: number;
        cursor?: string;
        urgency?: RequestUrgency;
        itemType?: ItemType;
    }): Promise<{
        items: ShelterRequestRecord[];
        nextCursor?: string;
    }>;
    updateRequest(user: AuthenticatedUser, requestId: string, input: UpdateRequestInput): Promise<ShelterRequestRecord>;
    cancelRequest(user: AuthenticatedUser, requestId: string, input: CancelRequestInput): Promise<ShelterRequestRecord>;
}
