export const USER_ROLES = [
  'DONOR',
  'CENTRE_OPERATOR',
  'SHELTER_OPERATOR',
  'VOLUNTEER',
  'ADMIN',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const ITEM_TYPES = ['BLANKET', 'JACKET'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const ITEM_CONDITIONS = ['NEW', 'GOOD', 'FAIR'] as const;
export type ItemCondition = (typeof ITEM_CONDITIONS)[number];

export const FULFILMENT_METHODS = ['PICKUP', 'DROP_OFF'] as const;
export type FulfilmentMethod = (typeof FULFILMENT_METHODS)[number];

export const DONATION_STATUSES = [
  'CREATED',
  'PICKUP_SCHEDULED',
  'COLLECTED',
  'DROPPED_OFF',
  'VERIFIED',
  'REJECTED',
  'ADDED_TO_INVENTORY',
] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];

export const STOCK_MOVEMENT_TYPES = [
  'DONATION_RECEIVED',
  'RESERVED',
  'PICKED_UP',
  'DELIVERED',
  'ADJUSTMENT',
  'RETURNED',
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const REQUEST_URGENCIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export type RequestUrgency = (typeof REQUEST_URGENCIES)[number];

export const REQUEST_STATUSES = [
  'OPEN',
  'PARTIALLY_ALLOCATED',
  'FULLY_ALLOCATED',
  'IN_PROGRESS',
  'FULFILLED',
  'CANCELLED',
  'ON_HOLD',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const VOLUNTEER_AVAILABILITY = ['AVAILABLE', 'OFFLINE'] as const;
export type VolunteerAvailability = (typeof VOLUNTEER_AVAILABILITY)[number];

export const VEHICLE_TYPES = ['FOOT', 'BICYCLE', 'MOTORCYCLE', 'CAR', 'VAN', 'TRUCK'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const RESERVATION_STATUSES = [
  'ACTIVE',
  'CONFIRMED',
  'PICKED_UP',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const DELIVERY_STATUSES = [
  'ASSIGNED',
  'PICKUP_PENDING',
  'IN_TRANSIT',
  'DELIVERED',
  'PARTIALLY_DELIVERED',
  'EXCEPTION',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const BUNDLE_STATUSES = [
  'AVAILABLE',
  'RESERVED',
  'PICKED_UP',
  'DELIVERED',
  'EXCEPTION',
  'CANCELLED',
] as const;
export type BundleStatus = (typeof BUNDLE_STATUSES)[number];

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface AuthenticatedUser {
  userId: string;
  role: UserRole;
  email?: string;
  groups: string[];
  tokenUse: 'id' | 'access';
  centerId?: string;
  shelterId?: string;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
