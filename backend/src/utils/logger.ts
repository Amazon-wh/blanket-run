
type LogLevel = 'info' | 'warn' | 'error';

function log(
  level: LogLevel,
  message: string,
  metadata?: Record<string, unknown>,
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...metadata,
  };

  const output = JSON.stringify(entry);

  if (level === 'error') {
    console.error(output);
  } else if (level === 'warn') {
    console.warn(output);
  } else {
    console.info(output);
  }
}

export const logger = {
  info: (message: string, metadata?: Record<string, unknown>) =>
    log('info', message, metadata),

  warn: (message: string, metadata?: Record<string, unknown>) =>
    log('warn', message, metadata),

  error: (message: string, metadata?: Record<string, unknown>) =>
    log('error', message, metadata),
};
