import type { AuthenticatedUser } from '../../types/common.types';
import type { AuthMeResponse } from './auth.types';
export declare class AuthService {
    getCurrentUserProfile(user: AuthenticatedUser): AuthMeResponse['data'];
}
export declare const authService: AuthService;
