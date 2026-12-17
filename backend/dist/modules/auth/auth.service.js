"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authService = exports.AuthService = void 0;
class AuthService {
    getCurrentUserProfile(user) {
        return {
            userId: user.userId,
            role: user.role,
            ...(user.email ? { email: user.email } : {}),
            groups: user.groups,
        };
    }
}
exports.AuthService = AuthService;
exports.authService = new AuthService();
//# sourceMappingURL=auth.service.js.map