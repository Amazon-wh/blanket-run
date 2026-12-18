import type { RequestHandler } from 'express';
import { type TokenVerifier } from '../services/tokenVerifier';
/**
 * Verifies the Bearer JWT from the Authorization header and attaches
 * the verified identity (`req.user`) to the request.
 */
export declare function authenticate(verifier?: TokenVerifier): RequestHandler;
