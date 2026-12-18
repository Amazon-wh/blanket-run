export const USER_ROLES = [
  'DONOR',
  'CENTRE_OPERATOR',
  'SHELTER_OPERATOR',
  'VOLUNTEER',
  'ADMIN',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export interface AuthenticatedUser {
  userId: string;
  email: string;
  role: UserRole;
  groups: string[];
}