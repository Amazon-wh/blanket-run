import type { RequestHandler } from 'express';
import { verifyAccessToken } from '../services/tokenVerifier.js';
import { ApiError } from '../utils/ApiError.js';
import { USER_ROLES } from '../modules/auth/auth.types.js';

interface TokenClaims {
  sub: string;
  'cognito:groups'?: unknown;
}

type TokenVerifier = (token: string) => Promise<TokenClaims>;

export function createAuthenticate(
  verifyToken: TokenVerifier,
): RequestHandler {
  return async (req, _res, next) => {
    try {
      const authorization = req.headers.authorization;

      if (!authorization?.startsWith('Bearer ')) {
        throw ApiError.unauthorized('Bearer token required');
      }

      const token = authorization.slice(7).trim();

      if (!token) {
        throw ApiError.unauthorized('Bearer token required');
      }

      const claims = await verifyToken(token);

      if (!claims.sub) {
        throw ApiError.unauthorized('Invalid user identity');
      }

      const groups = claims['cognito:groups'] ?? [];

      if (
        !Array.isArray(groups) ||
        !groups.every((group) => typeof group === 'string')
      ) {
        throw ApiError.forbidden('Invalid role claims');
      }

      const roles = groups.filter(
        (group): group is (typeof USER_ROLES)[number] =>
          USER_ROLES.includes(group as (typeof USER_ROLES)[number]),
      );

      if (roles.length !== 1) {
        throw ApiError.forbidden(
          'User must belong to exactly one supported role group',
        );
      }

      req.auth = {
        userId: claims.sub,
        role: roles[0],
        groups,
      };

      next();
    } catch (error) {
      if (error instanceof ApiError) {
        next(error);
      } else {
        next(ApiError.unauthorized('Invalid or expired access token'));
      }
    }
  };
}

export const authenticate = createAuthenticate(verifyAccessToken);