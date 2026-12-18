
import type { RequestHandler } from 'express';
import { verifyAccessToken } from '../services/tokenVerifier.js';
import { ApiError } from '../utils/ApiError.js';
import { USER_ROLES, type UserRole } from '../modules/auth/auth.types.js';

interface TokenClaims {
  sub: string;
  email?: string;
  'cognito:groups'?: unknown;
}

interface ApiGatewayEvent {
  requestContext?: {
    authorizer?: {
      jwt?: {
        claims?: Record<string, unknown>;
      };
    };
  };
}

interface ApiGatewayRequest extends Express.Request {
  apiGateway?: {
    event?: ApiGatewayEvent;
  };
}

type TokenVerifier = (token: string) => Promise<TokenClaims>;

function getApiGatewayClaims(req: Parameters<RequestHandler>[0]): TokenClaims | null {
  const event = (req as ApiGatewayRequest).apiGateway?.event;
  const claims = event?.requestContext?.authorizer?.jwt?.claims;

  if (!claims || typeof claims.sub !== 'string') {
    return null;
  }

  return {
  sub: claims.sub,
  email: typeof claims.email === 'string' ? claims.email : '',
  'cognito:groups': claims['cognito:groups'],
};
}

export function createAuthenticate(
  verifyToken: TokenVerifier,
): RequestHandler {
  return async (req, _res, next) => {
    try {
      const gatewayClaims = getApiGatewayClaims(req);

      let claims: TokenClaims;

      if (gatewayClaims) {
        claims = gatewayClaims;
      } else {
        const authorization = req.headers.authorization;

        if (!authorization?.startsWith('Bearer ')) {
          throw ApiError.unauthorized('Bearer token is required.');
        }

        const token = authorization.slice(7).trim();

        if (!token) {
          throw ApiError.unauthorized('Bearer token is required.');
        }

        claims = await verifyToken(token);
      }

      if (!claims.sub) {
        throw ApiError.unauthorized('Invalid user identity');
      }

      let groups: unknown = claims['cognito:groups'] ?? [];

      if (typeof groups === 'string') {
      try {
         groups = JSON.parse(groups);
      } catch {
         throw ApiError.forbidden('Invalid role claims');
      }
      }

      if (
      !Array.isArray(groups) ||
      !groups.every((group) => typeof group === 'string')
      ) {
      throw ApiError.forbidden('Invalid role claims');
      }

      const roles = groups.filter(
        (group): group is UserRole =>
          USER_ROLES.includes(group as UserRole),
      );

      if (roles.length !== 1) {
        throw ApiError.forbidden(
          'User must belong to exactly one supported role group',
        );
      }

      req.auth = {
         userId: claims.sub,
         email: typeof claims.email === 'string' ? claims.email : '',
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
