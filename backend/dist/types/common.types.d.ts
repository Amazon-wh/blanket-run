export declare const USER_ROLES: readonly ["DONOR", "CENTRE_OPERATOR", "SHELTER_OPERATOR", "VOLUNTEER", "ADMIN"];
export type UserRole = (typeof USER_ROLES)[number];
export declare const ITEM_TYPES: readonly ["BLANKET", "JACKET"];
export type ItemType = (typeof ITEM_TYPES)[number];
export interface AuthenticatedUser {
    userId: string;
    role: UserRole;
    email?: string;
    groups: string[];
    tokenUse: 'id' | 'access';
}
export interface ApiErrorPayload {
    error: {
        code: string;
        message: string;
        details?: unknown;
    };
}
