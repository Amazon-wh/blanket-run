import { Router } from 'express';
import type { DynamoRepository } from '../config/dynamodb';
import { type BundleVerificationPort } from '../services/bundleVerification';
import type { TokenVerifier } from '../services/tokenVerifier';
export interface ApiRouterOptions {
    tokenVerifier?: TokenVerifier;
    dynamoRepository?: DynamoRepository;
    bundlePort?: BundleVerificationPort;
}
export declare function createApiRouter(options?: ApiRouterOptions): Router;
