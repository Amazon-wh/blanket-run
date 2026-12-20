"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VolunteersService = void 0;
const ApiError_1 = require("../../utils/ApiError");
const geohash_1 = require("../../utils/geohash");
const volunteers_repository_1 = require("./volunteers.repository");
class VolunteersService {
    repo;
    constructor(repo = new volunteers_repository_1.VolunteersRepository()) {
        this.repo = repo;
    }
    async getMyProfile(user) {
        if (user.role !== 'VOLUNTEER') {
            throw ApiError_1.ApiError.forbidden('Only volunteers can access their volunteer profile');
        }
        const profile = await this.repo.getProfile(user.userId);
        if (!profile) {
            throw ApiError_1.ApiError.notFound('Volunteer profile not found');
        }
        return profile;
    }
    async getVolunteerProfileById(user, volunteerId) {
        if (user.role !== 'ADMIN' && user.userId !== volunteerId) {
            throw ApiError_1.ApiError.forbidden('You do not have permission to access this volunteer profile');
        }
        const profile = await this.repo.getProfile(volunteerId);
        if (!profile) {
            throw ApiError_1.ApiError.notFound('Volunteer profile not found');
        }
        return profile;
    }
    async upsertProfile(user, input) {
        if (user.role !== 'VOLUNTEER') {
            throw ApiError_1.ApiError.forbidden('Only volunteers can update their own profile');
        }
        const existing = await this.repo.getProfile(user.userId);
        const now = new Date().toISOString();
        const geohash = (0, geohash_1.encodeGeohash)(input.latitude, input.longitude, 5);
        const profile = {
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
        return this.repo.upsertProfile(profile);
    }
    async updateAvailability(user, input) {
        if (user.role !== 'VOLUNTEER') {
            throw ApiError_1.ApiError.forbidden('Only volunteers can update their availability status');
        }
        const existing = await this.repo.getProfile(user.userId);
        const latitude = input.latitude ?? existing?.latitude;
        const longitude = input.longitude ?? existing?.longitude;
        let geohash = existing?.geohash;
        if (latitude !== undefined && longitude !== undefined) {
            geohash = (0, geohash_1.encodeGeohash)(latitude, longitude, 5);
        }
        if (input.status === 'AVAILABLE' && (!geohash || latitude === undefined || longitude === undefined)) {
            throw ApiError_1.ApiError.validationError('Location coordinates (latitude and longitude) are required before becoming AVAILABLE');
        }
        const now = new Date().toISOString();
        return this.repo.updateAvailability({
            volunteerId: user.userId,
            status: input.status,
            latitude,
            longitude,
            geohash,
            updatedAt: now,
        });
    }
    async getVolunteerForDispatch(volunteerId) {
        return this.repo.getProfile(volunteerId);
    }
}
exports.VolunteersService = VolunteersService;
//# sourceMappingURL=volunteers.service.js.map