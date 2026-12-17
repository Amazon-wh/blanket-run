import { type JWTVerifyGetKey } from 'jose';
import { type AuthenticatedUser } from '../types/common.types';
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
export declare class CognitoTokenVerifier implements TokenVerifier {
    private readonly issuer;
    private readonly audience;
    private readonly clientId;
    private readonly keyResolver;
    constructor(options?: Partial<CognitoTokenVerifierOptions>);
    verify(token: string): Promise<AuthenticatedUser>;
}
export declare function getDefaultTokenVerifier(): TokenVerifier;
export declare function resetDefaultTokenVerifier(): void;
