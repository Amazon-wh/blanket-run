import {
  createRemoteJWKSet,
  errors as joseErrors,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import { getEnv } from '../config/env';
import { USER_ROLES, type AuthenticatedUser, type UserRole } from '../types/common.types';
import { ApiError } from '../utils/ApiError';

export interface TokenVerifier {
  verify(token: string): Promise<AuthenticatedUser>;
}

export interface CognitoTokenVerifierOptions {
  issuer: string;
  audience: string;
  clientId: string;
  jwksUri?: string;
  keyResolver?: JWTVerifyGetKey;
}

const ALLOWED_ALGORITHMS = ['RS256', 'RS384', 'RS512', 'ES256'];

function isValidRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
}

function extractRoleFromClaims(payload: JWTPayload): { role: UserRole; groups: string[] } {
  const rawGroups = payload['cognito:groups'];
  const groups = Array.isArray(rawGroups)
    ? rawGroups.filter((g): g is string => typeof g === 'string')
    : [];

  const customRole = payload['custom:role'];
  if (customRole !== undefined) {
    if (!isValidRole(customRole)) {
      throw ApiError.unauthorized('Invalid role claim in token');
    }
    return { role: customRole, groups };
  }

  if (groups.length > 0) {
    const validRoles = groups.filter(isValidRole);
    if (validRoles.length === 1) {
      return { role: validRoles[0], groups };
    }
    if (validRoles.length > 1) {
      throw ApiError.unauthorized('Ambiguous role claims in token');
    }
    throw ApiError.unauthorized('Token does not contain an authorized application role');
  }

  const directRole = payload['role'];
  if (directRole !== undefined) {
    if (!isValidRole(directRole)) {
      throw ApiError.unauthorized('Invalid role claim in token');
    }
    return { role: directRole, groups };
  }

  throw ApiError.unauthorized('Missing role claim in token');
}

function validateTokenUseAndAudience(
  payload: JWTPayload,
  expectedAudience: string,
  expectedClientId: string,
): 'id' | 'access' {
  const tokenUse = payload['token_use'];

  if (tokenUse === 'id') {
    const aud = payload.aud;
    const audMatches = Array.isArray(aud)
      ? aud.includes(expectedAudience)
      : aud === expectedAudience;
    if (!audMatches) {
      throw ApiError.unauthorized('Invalid token audience');
    }
    return 'id';
  }

  if (tokenUse === 'access') {
    const clientId = payload['client_id'];
    if (typeof clientId !== 'string' || clientId !== expectedClientId) {
      throw ApiError.unauthorized('Invalid token client_id');
    }
    return 'access';
  }

  throw ApiError.unauthorized('Unsupported or missing token_use claim');
}

export class CognitoTokenVerifier implements TokenVerifier {
  private readonly issuer: string;
  private readonly audience: string;
  private readonly clientId: string;
  private readonly keyResolver: JWTVerifyGetKey;

  constructor(options?: Partial<CognitoTokenVerifierOptions>) {
    const env = getEnv();
    this.issuer = options?.issuer ?? env.JWT_ISSUER;
    this.audience = options?.audience ?? env.JWT_AUDIENCE;
    this.clientId = options?.clientId ?? env.COGNITO_CLIENT_ID;

    if (options?.keyResolver) {
      this.keyResolver = options.keyResolver;
    } else {
      const jwksUri = options?.jwksUri ?? `${this.issuer.replace(/\/$/, '')}/.well-known/jwks.json`;
      this.keyResolver = createRemoteJWKSet(new URL(jwksUri), {
        cacheMaxAge: 10 * 60 * 1000, // 10 minutes
        cooldownDuration: 30 * 1000, // 30 seconds between forced refreshes on unknown kid
      });
    }
  }

  async verify(token: string): Promise<AuthenticatedUser> {
    if (!token || typeof token !== 'string' || token.split('.').length !== 3) {
      throw ApiError.unauthorized('Malformed authentication token');
    }

    let payload: JWTPayload;
    try {
      const verified = await jwtVerify(token, this.keyResolver, {
        issuer: this.issuer,
        algorithms: ALLOWED_ALGORITHMS,
      });
      payload = verified.payload;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      if (error instanceof joseErrors.JWTExpired) {
        throw ApiError.unauthorized('Authentication token has expired');
      }
      if (
        error instanceof joseErrors.JWTClaimValidationFailed ||
        error instanceof joseErrors.JWSSignatureVerificationFailed ||
        error instanceof joseErrors.JWSInvalid ||
        error instanceof joseErrors.JWTInvalid ||
        error instanceof joseErrors.JWKSNoMatchingKey
      ) {
        throw ApiError.unauthorized('Invalid authentication token');
      }
      throw ApiError.unauthorized('Authentication token verification failed');
    }

    if (typeof payload.sub !== 'string' || payload.sub.trim() === '') {
      throw ApiError.unauthorized('Token is missing subject identity');
    }

    const tokenUse = validateTokenUseAndAudience(payload, this.audience, this.clientId);
    const { role, groups } = extractRoleFromClaims(payload);
    const email = typeof payload['email'] === 'string' ? payload['email'] : undefined;
    const centerId =
      typeof payload['custom:centerId'] === 'string'
        ? payload['custom:centerId']
        : typeof payload['custom:centreId'] === 'string'
          ? payload['custom:centreId']
          : undefined;
    const shelterId =
      typeof payload['custom:shelterId'] === 'string' ? payload['custom:shelterId'] : undefined;

    return {
      userId: payload.sub,
      role,
      email,
      groups,
      tokenUse,
      ...(centerId ? { centerId } : {}),
      ...(shelterId ? { shelterId } : {}),
    };
  }
}

let defaultVerifier: TokenVerifier | undefined;

export function getDefaultTokenVerifier(): TokenVerifier {
  if (!defaultVerifier) {
    defaultVerifier = new CognitoTokenVerifier();
  }
  return defaultVerifier;
}

export function resetDefaultTokenVerifier(): void {
  defaultVerifier = undefined;
}
