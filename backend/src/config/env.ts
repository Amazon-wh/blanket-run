import { z } from 'zod';

export type NodeEnv = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'silent';

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z
    .string()
    .optional()
    .transform((val) => {
      if (val === undefined || val.trim() === '') return 4000;
      const parsed = Number(val);
      return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : NaN;
    })
    .refine((val) => !Number.isNaN(val), {
      message: 'PORT must be a valid integer between 1 and 65535',
    }),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).optional(),
  AWS_REGION: z.string().trim().min(1).optional(),
  DYNAMODB_TABLE: z.string().trim().min(1).optional(),
  DYNAMODB_ENDPOINT: z.string().trim().url('DYNAMODB_ENDPOINT must be a valid URL').optional(),
  COGNITO_USER_POOL_ID: z.string().trim().min(1).optional(),
  COGNITO_CLIENT_ID: z.string().trim().min(1).optional(),
  FRONTEND_ORIGIN: z.string().trim().min(1).optional(),
  UPLOAD_BUCKET: z.string().trim().min(1).optional(),
  WEBSOCKET_MANAGEMENT_ENDPOINT: z
    .string()
    .trim()
    .url('WEBSOCKET_MANAGEMENT_ENDPOINT must be a valid URL')
    .optional(),
  EVENT_BUS_NAME: z.string().trim().min(1).optional(),
  JWT_ISSUER: z.string().trim().url('JWT_ISSUER must be a valid URL').optional(),
  JWT_AUDIENCE: z.string().trim().min(1).optional(),
});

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
  UPLOAD_BUCKET?: string;
  WEBSOCKET_MANAGEMENT_ENDPOINT?: string;
  EVENT_BUS_NAME?: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
}

function parseOrigins(rawOrigin: string): string[] {
  return rawOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Validates and normalizes environment variables.
 * Throws a descriptive Error if required configuration is missing or invalid.
 * Never substitutes insecure defaults when NODE_ENV === 'production'.
 */
export function parseEnv(raw: NodeJS.ProcessEnv): EnvConfig {
  const cleanedRaw: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    cleanedRaw[key] = value === '' ? undefined : value;
  }

  cleanedRaw.DYNAMODB_TABLE ??= cleanedRaw.TABLE_NAME;
  cleanedRaw.COGNITO_USER_POOL_ID ??= cleanedRaw.USER_POOL_ID;
  cleanedRaw.COGNITO_CLIENT_ID ??= cleanedRaw.USER_POOL_CLIENT_ID;

  const parsed = rawEnvSchema.safeParse(cleanedRaw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  const isProd = data.NODE_ENV === 'production';

  const missingInProd: string[] = [];
  if (isProd) {
    if (!data.AWS_REGION) missingInProd.push('AWS_REGION');
    if (!data.DYNAMODB_TABLE) missingInProd.push('DYNAMODB_TABLE');
    if (!data.COGNITO_USER_POOL_ID) missingInProd.push('COGNITO_USER_POOL_ID');
    if (!data.COGNITO_CLIENT_ID) missingInProd.push('COGNITO_CLIENT_ID');
    if (!data.FRONTEND_ORIGIN) missingInProd.push('FRONTEND_ORIGIN');
  }

  if (missingInProd.length > 0) {
    throw new Error(
      `Missing required production environment variables: ${missingInProd.join(', ')}`,
    );
  }

  const awsRegion = data.AWS_REGION ?? 'ap-south-1';
  const dynamoTable = data.DYNAMODB_TABLE ?? 'BlanketRun';
  const cognitoUserPoolId = data.COGNITO_USER_POOL_ID ?? `${awsRegion}_devPool`;
  const cognitoClientId = data.COGNITO_CLIENT_ID ?? 'dev-cognito-client-id';
  const rawFrontendOrigin = data.FRONTEND_ORIGIN ?? 'http://localhost:5173';

  const frontendOrigins = parseOrigins(rawFrontendOrigin);
  if (frontendOrigins.length === 0) {
    throw new Error('FRONTEND_ORIGIN must contain at least one valid origin');
  }

  if (isProd && frontendOrigins.includes('*')) {
    throw new Error('FRONTEND_ORIGIN cannot contain wildcard "*" in production');
  }

  for (const origin of frontendOrigins) {
    if (origin !== '*') {
      try {
        new URL(origin);
      } catch {
        throw new Error(`FRONTEND_ORIGIN contains an invalid URL: ${origin}`);
      }
    }
  }

  const jwtIssuer =
    data.JWT_ISSUER ?? `https://cognito-idp.${awsRegion}.amazonaws.com/${cognitoUserPoolId}`;
  const jwtAudience = data.JWT_AUDIENCE ?? cognitoClientId;
  const logLevel = data.LOG_LEVEL ?? (data.NODE_ENV === 'test' ? 'silent' : 'info');

  return {
    NODE_ENV: data.NODE_ENV,
    PORT: data.PORT,
    LOG_LEVEL: logLevel,
    AWS_REGION: awsRegion,
    DYNAMODB_TABLE: dynamoTable,
    DYNAMODB_ENDPOINT: data.DYNAMODB_ENDPOINT,
    COGNITO_USER_POOL_ID: cognitoUserPoolId,
    COGNITO_CLIENT_ID: cognitoClientId,
    FRONTEND_ORIGINS: frontendOrigins,
    ...(data.UPLOAD_BUCKET ? { UPLOAD_BUCKET: data.UPLOAD_BUCKET } : {}),
    ...(data.WEBSOCKET_MANAGEMENT_ENDPOINT
      ? { WEBSOCKET_MANAGEMENT_ENDPOINT: data.WEBSOCKET_MANAGEMENT_ENDPOINT }
      : {}),
    ...(data.EVENT_BUS_NAME ? { EVENT_BUS_NAME: data.EVENT_BUS_NAME } : {}),
    JWT_ISSUER: jwtIssuer,
    JWT_AUDIENCE: jwtAudience,
  };
}

let cachedEnv: EnvConfig | undefined;

export function getEnv(): EnvConfig {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = undefined;
}
