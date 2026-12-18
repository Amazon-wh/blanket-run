import type { VehicleType, VolunteerAvailability } from '../../types/common.types';
export interface VolunteerProfile {
    volunteerId: string;
    name: string;
    location: string;
    latitude: number;
    longitude: number;
    geohash: string;
    availability: VolunteerAvailability;
    vehicleType: VehicleType;
    carryingCapacity: number;
    createdAt: string;
    updatedAt: string;
}
export interface UpsertVolunteerProfileInput {
    name: string;
    location: string;
    latitude: number;
    longitude: number;
    vehicleType: VehicleType;
    carryingCapacity: number;
}
export interface UpdateVolunteerStatusInput {
    status: VolunteerAvailability;
    latitude?: number;
    longitude?: number;
}
