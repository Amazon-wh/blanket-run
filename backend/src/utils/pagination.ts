import { ApiError } from './ApiError';

export function encodeCursor(payload: Record<string, unknown> | undefined): string | undefined {
  if (!payload || Object.keys(payload).length === 0) {
    return undefined;
  }
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor<T = Record<string, unknown>>(cursor: string | undefined): T | undefined {
  if (!cursor) {
    return undefined;
  }
  try {
    const json = Buffer.from(cursor, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('Invalid cursor structure');
    }
    return parsed as T;
  } catch {
    throw ApiError.badRequest('Invalid pagination cursor');
  }
}
