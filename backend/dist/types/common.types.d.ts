export declare const USER_ROLES: readonly ["DONOR", "CENTRE_OPERATOR", "SHELTER_OPERATOR", "VOLUNTEER", "ADMIN"];
export type UserRole = (typeof USER_ROLES)[number];
export declare const ITEM_TYPES: readonly ["BLANKET", "JACKET"];
export type ItemType = (typeof ITEM_TYPES)[number];
export declare const ITEM_CONDITIONS: readonly ["NEW", "GOOD", "FAIR"];
export type ItemCondition = (typeof ITEM_CONDITIONS)[number];
export declare const FULFILMENT_METHODS: readonly ["PICKUP", "DROP_OFF"];
export type FulfilmentMethod = (typeof FULFILMENT_METHODS)[number];
export declare const DONATION_STATUSES: readonly ["CREATED", "PICKUP_SCHEDULED", "COLLECTED", "DROPPED_OFF", "VERIFIED", "REJECTED", "ADDED_TO_INVENTORY"];
export type DonationStatus = (typeof DONATION_STATUSES)[number];
export declare const STOCK_MOVEMENT_TYPES: readonly ["DONATION_RECEIVED", "RESERVED", "PICKED_UP", "DELIVERED", "ADJUSTMENT", "RETURNED"];
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];
export declare const REQUEST_URGENCIES: readonly ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
export type RequestUrgency = (typeof REQUEST_URGENCIES)[number];
export declare const REQUEST_STATUSES: readonly ["OPEN", "PARTIALLY_ALLOCATED", "FULLY_ALLOCATED", "IN_PROGRESS", "FULFILLED", "CANCELLED", "ON_HOLD"];
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export declare const VOLUNTEER_AVAILABILITY: readonly ["AVAILABLE", "OFFLINE"];
export type VolunteerAvailability = (typeof VOLUNTEER_AVAILABILITY)[number];
export declare const VEHICLE_TYPES: readonly ["FOOT", "BICYCLE", "MOTORCYCLE", "CAR", "VAN", "TRUCK"];
export type VehicleType = (typeof VEHICLE_TYPES)[number];
export declare const RESERVATION_STATUSES: readonly ["ACTIVE", "CONFIRMED", "PICKED_UP", "COMPLETED", "CANCELLED", "EXPIRED"];
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
export declare const DELIVERY_STATUSES: readonly ["ASSIGNED", "PICKUP_PENDING", "IN_TRANSIT", "DELIVERED", "PARTIALLY_DELIVERED", "EXCEPTION"];
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export declare const BUNDLE_STATUSES: readonly ["AVAILABLE", "RESERVED", "PICKED_UP", "DELIVERED", "EXCEPTION", "CANCELLED"];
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
