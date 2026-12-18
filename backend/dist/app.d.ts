import express, { type Express } from 'express';
import type { DynamoRepository } from './config/dynamodb';
import type { TokenVerifier } from './services/tokenVerifier';
export interface CreateAppOptions {
    tokenVerifier?: TokenVerifier;
    dynamoRepository?: DynamoRepository;
    /**
     * Hook intended solely for automated tests to mount temporary routes
     * for exercising middleware (e.g. authorize, validate, errorHandler)
     * without polluting production routes.
     */
    mountExtraRoutes?: (app: Express) => void;
}
export declare function createApp(options?: CreateAppOptions): Express;
export declare const app: express.Express;
