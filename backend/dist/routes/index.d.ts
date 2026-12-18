import { Router } from 'express';
import type { DynamoRepository } from '../config/dynamodb';
import type { TokenVerifier } from '../services/tokenVerifier';
export interface ApiRouterOptions {
    tokenVerifier?: TokenVerifier;
    dynamoRepository?: DynamoRepository;
}
export declare function createApiRouter(options?: ApiRouterOptions): Router;
