import { getEnv, type LogLevel } from '../config/env';
import { getRequestContext } from './requestContext';

const LOG_PRIORITY: Record<LogLevel, number> = {
  fatal: 60,
  error: 50,
  warn: 40,
  info: 30,
  debug: 20,
  silent: 100,
};

const REDACTED_KEYS = new Set([
  'authorization',
  'token',
  'accesstoken',
  'idtoken',
  'refreshtoken',
  'password',
  'secret',
  'apikey',
  'x-api-key',
  'privatekey',
  'aws_secret_access_key',
  'aws_session_token',
  'qrtokenid',
  'uploadurl',
  'latitude',
  'longitude',
  'lat',
  'lng',
  'lon',
  'coordinates',
  'exactlocation',
  'jwttoken',
]);

function sanitizeString(value: string): string {
  if (value.startsWith('Bearer ')) {
    return 'Bearer [REDACTED]';
  }
  return value;
}

function sanitizeMeta(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeString(value.message),
      ...(value.stack ? { stack: sanitizeString(value.stack) } : {}),
    };
  }
  if (typeof value === 'string') {
    return sanitizeString(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMeta(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeMeta(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function getLogEnvironment(): string {
  try {
    return getEnv().NODE_ENV;
  } catch {
    return process.env.NODE_ENV ?? 'development';
  }
}

function shouldLog(level: Exclude<LogLevel, 'silent'>): boolean {
  try {
    const configured = getEnv().LOG_LEVEL;
    return LOG_PRIORITY[level] >= LOG_PRIORITY[configured];
  } catch {
    return LOG_PRIORITY[level] >= LOG_PRIORITY.info;
  }
}

function writeLog(
  level: Exclude<LogLevel, 'silent'>,
  message: string,
  meta?: Record<string, unknown>,
): void {
  if (!shouldLog(level)) {
    return;
  }

  const ctx = getRequestContext();
  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level: level.toUpperCase(),
    message,
    service: 'blanket-run-backend',
    environment: getLogEnvironment(),
    ...(ctx?.awsRequestId ? { awsRequestId: ctx.awsRequestId } : {}),
    ...(ctx?.requestId ? { requestId: ctx.requestId } : {}),
    ...(ctx?.route ? { route: ctx.route } : {}),
    ...(ctx?.method ? { method: ctx.method } : {}),
  };

  if (meta && Object.keys(meta).length > 0) {
    entry.meta = sanitizeMeta(meta);
  }

  const serialized = JSON.stringify(entry);
  if (level === 'error' || level === 'fatal') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else {
    console.log(serialized);
  }
}

export const logger = {
  fatal: (message: string, meta?: Record<string, unknown>): void =>
    writeLog('fatal', message, meta),
  error: (message: string, meta?: Record<string, unknown>): void =>
    writeLog('error', message, meta),
  warn: (message: string, meta?: Record<string, unknown>): void =>
    writeLog('warn', message, meta),
  info: (message: string, meta?: Record<string, unknown>): void =>
    writeLog('info', message, meta),
  debug: (message: string, meta?: Record<string, unknown>): void =>
    writeLog('debug', message, meta),
};
