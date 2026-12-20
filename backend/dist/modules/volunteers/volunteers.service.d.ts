import type { AuthenticatedUser } from '../../types/common.types';
import { VolunteersRepository } from './volunteers.repository';
import type { UpdateVolunteerStatusInput, UpsertVolunteerProfileInput, VolunteerProfile } from './volunteers.types';
export declare class VolunteersService {
    private readonly repo;
    constructor(repo?: VolunteersRepository);
    getMyProfile(user: AuthenticatedUser): Promise<VolunteerProfile>;
    getVolunteerProfileById(user: AuthenticatedUser, volunteerId: string): Promise<VolunteerProfile>;
    upsertProfile(user: AuthenticatedUser, input: UpsertVolunteerProfileInput): Promise<VolunteerProfile>;
    updateAvailability(user: AuthenticatedUser, input: UpdateVolunteerStatusInput): Promise<VolunteerProfile>;
    getVolunteerForDispatch(volunteerId: string): Promise<VolunteerProfile | null>;
}
