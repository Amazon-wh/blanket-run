export type NodeEnv = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'silent';
export interface EnvConfig {
    NODE_ENV: NodeEnv;
    PORT: number;
    LOG_LEVEL: LogLevel;
    AWS_REGION: string;
    DYNAMODB_TABLE: string;
    DYNAMODB_ENDPOINT?: string;
    COGNITO_USER_POOL_ID: string;
    COGNITO_CLIENT_ID: string;
    FRONTEND_ORIGINS: string[];
    JWT_ISSUER: string;
    JWT_AUDIENCE: string;
}
/**
 * Validates and normalizes environment variables.
 * Throws a descriptive Error if required configuration is missing or invalid.
 * Never substitutes insecure defaults when NODE_ENV === 'production'.
 */
export declare function parseEnv(raw: NodeJS.ProcessEnv): EnvConfig;
export declare function getEnv(): EnvConfig;
export declare function resetEnvCache(): void;
