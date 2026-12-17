import type { AuthenticatedUser } from '../../types/common.types';
import type { AuthMeResponse } from './auth.types';

export class AuthService {
  getCurrentUserProfile(user: AuthenticatedUser): AuthMeResponse['data'] {
    return {
      userId: user.userId,
      role: user.role,
      ...(user.email ? { email: user.email } : {}),
      groups: user.groups,
    };
  }
}

export const authService = new AuthService();
