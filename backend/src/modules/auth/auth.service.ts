import type { AuthenticatedUser } from '../../types/common.types';
import type { AuthMeResponse } from './auth.types';

export class AuthService {
  getCurrentUserProfile(user: AuthenticatedUser): AuthMeResponse['data'] {
    return {
      userId: user.userId,
      role: user.role,
      ...(user.email ? { email: user.email } : {}),
      groups: user.groups,
      ...(user.centerId ? { centerId: user.centerId } : {}),
      ...(user.shelterId ? { shelterId: user.shelterId } : {}),
    };
  }
}

export const authService = new AuthService();
