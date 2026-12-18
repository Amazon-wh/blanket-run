import type { UserRole } from '../../types/common.types';

export interface AuthMeResponse {
  success: true;
  data: {
    userId: string;
    role: UserRole;
    email?: string;
    groups: string[];
    centerId?: string;
    shelterId?: string;
  };
}
