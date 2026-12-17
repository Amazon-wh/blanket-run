import { Router } from 'express';
import type { TokenVerifier } from '../services/tokenVerifier';
export interface ApiRouterOptions {
    tokenVerifier?: TokenVerifier;
}
export declare function createApiRouter(options?: ApiRouterOptions): Router;
