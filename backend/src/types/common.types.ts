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
