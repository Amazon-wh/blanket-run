import { Router } from 'express';
import type { TokenVerifier } from '../../services/tokenVerifier';
export declare function createAuthRouter(tokenVerifier?: TokenVerifier): Router;
