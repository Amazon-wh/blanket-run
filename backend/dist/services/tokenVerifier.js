"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CognitoTokenVerifier = void 0;
exports.getDefaultTokenVerifier = getDefaultTokenVerifier;
exports.resetDefaultTokenVerifier = resetDefaultTokenVerifier;
const jose_1 = require("jose");
const env_1 = require("../config/env");
const common_types_1 = require("../types/common.types");
const ApiError_1 = require("../utils/ApiError");
const ALLOWED_ALGORITHMS = ['RS256', 'RS384', 'RS512', 'ES256'];
function isValidRole(value) {
    return typeof value === 'string' && common_types_1.USER_ROLES.includes(value);
}
function extractRoleFromClaims(payload) {
    const rawGroups = payload['cognito:groups'];
    const groups = Array.isArray(rawGroups)
        ? rawGroups.filter((g) => typeof g === 'string')
        : [];
    const customRole = payload['custom:role'];
    if (customRole !== undefined) {
        if (!isValidRole(customRole)) {
            throw ApiError_1.ApiError.unauthorized('Invalid role claim in token');
        }
        return { role: customRole, groups };
    }
    if (groups.length > 0) {
        const validRoles = groups.filter(isValidRole);
        if (validRoles.length === 1) {
            return { role: validRoles[0], groups };
        }
        if (validRoles.length > 1) {
            throw ApiError_1.ApiError.unauthorized('Ambiguous role claims in token');
        }
        throw ApiError_1.ApiError.unauthorized('Token does not contain an authorized application role');
    }
    const directRole = payload['role'];
    if (directRole !== undefined) {
        if (!isValidRole(directRole)) {
            throw ApiError_1.ApiError.unauthorized('Invalid role claim in token');
        }
        return { role: directRole, groups };
    }
    throw ApiError_1.ApiError.unauthorized('Missing role claim in token');
}
function validateTokenUseAndAudience(payload, expectedAudience, expectedClientId) {
    const tokenUse = payload['token_use'];
    if (tokenUse === 'id') {
        const aud = payload.aud;
        const audMatches = Array.isArray(aud)
            ? aud.includes(expectedAudience)
            : aud === expectedAudience;
        if (!audMatches) {
            throw ApiError_1.ApiError.unauthorized('Invalid token audience');
        }
        return 'id';
    }
    if (tokenUse === 'access') {
        const clientId = payload['client_id'];
        if (typeof clientId !== 'string' || clientId !== expectedClientId) {
            throw ApiError_1.ApiError.unauthorized('Invalid token client_id');
        }
        return 'access';
    }
    throw ApiError_1.ApiError.unauthorized('Unsupported or missing token_use claim');
}
class CognitoTokenVerifier {
    issuer;
    audience;
    clientId;
    keyResolver;
    constructor(options) {
        const env = (0, env_1.getEnv)();
        this.issuer = options?.issuer ?? env.JWT_ISSUER;
        this.audience = options?.audience ?? env.JWT_AUDIENCE;
        this.clientId = options?.clientId ?? env.COGNITO_CLIENT_ID;
        if (options?.keyResolver) {
            this.keyResolver = options.keyResolver;
        }
        else {
            const jwksUri = options?.jwksUri ?? `${this.issuer.replace(/\/$/, '')}/.well-known/jwks.json`;
            this.keyResolver = (0, jose_1.createRemoteJWKSet)(new URL(jwksUri), {
                cacheMaxAge: 10 * 60 * 1000, // 10 minutes
                cooldownDuration: 30 * 1000, // 30 seconds between forced refreshes on unknown kid
            });
        }
    }
    async verify(token) {
        if (!token || typeof token !== 'string' || token.split('.').length !== 3) {
            throw ApiError_1.ApiError.unauthorized('Malformed authentication token');
        }
        let payload;
        try {
            const verified = await (0, jose_1.jwtVerify)(token, this.keyResolver, {
                issuer: this.issuer,
                algorithms: ALLOWED_ALGORITHMS,
            });
            payload = verified.payload;
        }
        catch (error) {
            if (error instanceof ApiError_1.ApiError) {
                throw error;
            }
            if (error instanceof jose_1.errors.JWTExpired) {
                throw ApiError_1.ApiError.unauthorized('Authentication token has expired');
            }
            if (error instanceof jose_1.errors.JWTClaimValidationFailed ||
                error instanceof jose_1.errors.JWSSignatureVerificationFailed ||
                error instanceof jose_1.errors.JWSInvalid ||
                error instanceof jose_1.errors.JWTInvalid ||
                error instanceof jose_1.errors.JWKSNoMatchingKey) {
                throw ApiError_1.ApiError.unauthorized('Invalid authentication token');
            }
            throw ApiError_1.ApiError.unauthorized('Authentication token verification failed');
        }
        if (typeof payload.sub !== 'string' || payload.sub.trim() === '') {
            throw ApiError_1.ApiError.unauthorized('Token is missing subject identity');
        }
        const tokenUse = validateTokenUseAndAudience(payload, this.audience, this.clientId);
        const { role, groups } = extractRoleFromClaims(payload);
        const email = typeof payload['email'] === 'string' ? payload['email'] : undefined;
        const centerId = typeof payload['custom:centerId'] === 'string'
            ? payload['custom:centerId']
            : typeof payload['custom:centreId'] === 'string'
                ? payload['custom:centreId']
                : undefined;
        const shelterId = typeof payload['custom:shelterId'] === 'string' ? payload['custom:shelterId'] : undefined;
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
exports.CognitoTokenVerifier = CognitoTokenVerifier;
let defaultVerifier;
function getDefaultTokenVerifier() {
    if (!defaultVerifier) {
        defaultVerifier = new CognitoTokenVerifier();
    }
    return defaultVerifier;
}
function resetDefaultTokenVerifier() {
    defaultVerifier = undefined;
}
//# sourceMappingURL=tokenVerifier.js.map