import type { AuthenticatedUser } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import { encodeGeohash } from '../../utils/geohash';
import { VolunteersRepository } from './volunteers.repository';
import { emitRealtime, resourceRooms } from '../realtime/realtime.events';
import type {
  UpdateVolunteerStatusInput,
  UpsertVolunteerProfileInput,
  VolunteerProfile,
} from './volunteers.types';

export class VolunteersService {
  private readonly repo: VolunteersRepository;

  constructor(repo = new VolunteersRepository()) {
    this.repo = repo;
  }

  async getMyProfile(user: AuthenticatedUser): Promise<VolunteerProfile> {
    if (user.role !== 'VOLUNTEER') {
      throw ApiError.forbidden('Only volunteers can access their volunteer profile');
    }
    const profile = await this.repo.getProfile(user.userId);
    if (!profile) {
      throw ApiError.notFound('Volunteer profile not found');
    }
    return profile;
  }

  async getVolunteerProfileById(
    user: AuthenticatedUser,
    volunteerId: string,
  ): Promise<VolunteerProfile> {
    if (user.role !== 'ADMIN' && user.userId !== volunteerId) {
      throw ApiError.forbidden('You do not have permission to access this volunteer profile');
    }
    const profile = await this.repo.getProfile(volunteerId);
    if (!profile) {
      throw ApiError.notFound('Volunteer profile not found');
    }
    return profile;
  }

  async upsertProfile(
    user: AuthenticatedUser,
    input: UpsertVolunteerProfileInput,
  ): Promise<VolunteerProfile> {
    if (user.role !== 'VOLUNTEER') {
      throw ApiError.forbidden('Only volunteers can update their own profile');
    }

    const existing = await this.repo.getProfile(user.userId);
    const now = new Date().toISOString();
    const geohash = encodeGeohash(input.latitude, input.longitude, 5);

    const profile: VolunteerProfile = {
      volunteerId: user.userId,
      name: input.name,
      location: input.location,
      latitude: input.latitude,
      longitude: input.longitude,
      geohash,
      availability: existing?.availability ?? 'OFFLINE',
      vehicleType: input.vehicleType,
      carryingCapacity: input.carryingCapacity,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const saved = await this.repo.upsertProfile(profile);
    await emitRealtime('volunteer.updated', resourceRooms({ volunteerId: user.userId }), {
      volunteerId: user.userId, availability: saved.availability,
    });
    return saved;
  }

  async updateAvailability(
    user: AuthenticatedUser,
    input: UpdateVolunteerStatusInput,
  ): Promise<VolunteerProfile> {
    if (user.role !== 'VOLUNTEER') {
      throw ApiError.forbidden('Only volunteers can update their availability status');
    }

    const existing = await this.repo.getProfile(user.userId);
    const latitude = input.latitude ?? existing?.latitude;
    const longitude = input.longitude ?? existing?.longitude;

    let geohash = existing?.geohash;
    if (latitude !== undefined && longitude !== undefined) {
      geohash = encodeGeohash(latitude, longitude, 5);
    }

    if (input.status === 'AVAILABLE' && (!geohash || latitude === undefined || longitude === undefined)) {
      throw ApiError.validationError(
        'Location coordinates (latitude and longitude) are required before becoming AVAILABLE',
      );
    }

    const now = new Date().toISOString();
    const saved = await this.repo.updateAvailability({
      volunteerId: user.userId,
      status: input.status,
      latitude,
      longitude,
      geohash,
      updatedAt: now,
    });
    await emitRealtime('volunteer.updated', resourceRooms({ volunteerId: user.userId }), {
      volunteerId: user.userId, availability: saved.availability,
    });
    return saved;
  }
}
