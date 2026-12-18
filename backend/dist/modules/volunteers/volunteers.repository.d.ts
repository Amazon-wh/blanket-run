import { DynamoRepository } from '../../config/dynamodb';
import type { VolunteerAvailability } from '../../types/common.types';
import type { VolunteerProfile } from './volunteers.types';
export declare class VolunteersRepository {
    private readonly db;
    constructor(db?: DynamoRepository);
    getProfile(volunteerId: string): Promise<VolunteerProfile | null>;
    upsertProfile(profile: VolunteerProfile): Promise<VolunteerProfile>;
    updateAvailability(params: {
        volunteerId: string;
        status: VolunteerAvailability;
        latitude?: number;
        longitude?: number;
        geohash?: string;
        updatedAt: string;
    }): Promise<VolunteerProfile>;
}
