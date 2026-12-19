import { getEnv, type LogLevel } from '../config/env';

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

function sanitizeMeta(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    if (value.startsWith('Bearer ')) {
      return 'Bearer [REDACTED]';
    }
    return value;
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

  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    service: 'blanket-run-backend',
    message,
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
