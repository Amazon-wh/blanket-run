import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { Request, RequestHandler } from 'express';

type Role =
  | 'DONOR'
  | 'CENTRE_OPERATOR'
  | 'SHELTER_OPERATOR'
  | 'VOLUNTEER'
  | 'ADMIN';

export interface AuthenticatedProfile {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

const ROLES = new Set<Role>([
  'DONOR',
  'CENTRE_OPERATOR',
  'SHELTER_OPERATOR',
  'VOLUNTEER',
  'ADMIN',
]);

interface ApiGatewayRequest extends Request {
  apiGateway?: {
    event?: {
      requestContext?: {
        authorizer?: {
          jwt?: {
            claims?: Record<string, unknown>;
          };
        };
      };
    };
  };
  authUser?: AuthenticatedProfile;
}

export class AuthenticationError extends Error {
  readonly statusCode: 401 | 403;

  constructor(
    message: string,
    statusCode: 401 | 403,
  ) {
    super(message);
    this.name = 'AuthenticationError';
    this.statusCode = statusCode;
  }
}

export function profileFromClaims(claims: Record<string, unknown>): AuthenticatedProfile {
  const userId = claims.sub;
  const groups = claims['cognito:groups'];
  if (typeof userId !== 'string' || !userId) {
    throw new AuthenticationError('Token has no subject.', 401);
  }

  const groupNames =
    Array.isArray(groups) ? groups : typeof groups === 'string' ? parseGroupClaim(groups) : [];
  const roles = groupNames.filter(
    (group): group is Role => typeof group === 'string' && ROLES.has(group as Role),
  );
  if (roles.length !== 1) {
    throw new AuthenticationError('Token must contain exactly one application role.', 403);
  }

  const email = typeof claims.email === 'string' ? claims.email : '';
  const name =
    (typeof claims.name === 'string' && claims.name) ||
    (typeof claims.given_name === 'string' && claims.given_name) ||
    email ||
    userId;

  return { userId, name, email, role: roles[0] };
}

function parseGroupClaim(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((group): group is string => typeof group === 'string');
  } catch {
    if (ROLES.has(value as Role)) return [value];
  }
  return [];
}

let verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;

function getLocalVerifier() {
  const userPoolId = process.env.USER_POOL_ID;
  const clientId = process.env.USER_POOL_CLIENT_ID;
  if (!userPoolId || !clientId) {
    throw new Error('USER_POOL_ID and USER_POOL_CLIENT_ID are required to verify local tokens.');
  }

  verifier ??= CognitoJwtVerifier.create({
    userPoolId,
    clientId,
    tokenUse: 'id',
  });
  return verifier;
}

async function authenticateRequest(request: Request): Promise<AuthenticatedProfile> {
  const apiGatewayClaims = (request as ApiGatewayRequest).apiGateway?.event
    ?.requestContext?.authorizer?.jwt?.claims;
  if (apiGatewayClaims) {
    return profileFromClaims(apiGatewayClaims);
  }

  const authorization = request.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    throw new AuthenticationError('Bearer token is required.', 401);
  }

  const localVerifier = getLocalVerifier();
  try {
    const claims = await localVerifier.verify(authorization.slice(7));
    return profileFromClaims(claims);
  } catch (error) {
    if (error instanceof AuthenticationError) throw error;
    throw new AuthenticationError('Bearer token is invalid or expired.', 401);
  }
}

function authorizationMiddleware(allowedRoles?: readonly Role[]): RequestHandler {
  return (request, response, next) => {
    void authenticateRequest(request)
      .then((user) => {
        if (allowedRoles && !allowedRoles.includes(user.role)) {
          response.status(403).json({
            error: { code: 'FORBIDDEN', message: 'Your role cannot access this resource.' },
          });
          return;
        }
        (request as ApiGatewayRequest).authUser = user;
        next();
      })
      .catch((error: unknown) => {
        if (error instanceof AuthenticationError) {
          response.status(error.statusCode).json({
            error: {
              code: error.statusCode === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN',
              message: error.message,
            },
          });
          return;
        }
        next(error);
      });
  };
}

export const requireAuthentication = authorizationMiddleware();

export function requireRoles(...roles: Role[]): RequestHandler {
  if (roles.length === 0) throw new RangeError('At least one authorized role is required.');
  return authorizationMiddleware(roles);
}

export function authenticatedUser(request: Request): AuthenticatedProfile {
  const user = (request as ApiGatewayRequest).authUser;
  if (!user) throw new Error('Authentication middleware did not set the user.');
  return user;
}
