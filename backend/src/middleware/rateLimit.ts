import { createHash } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import {
  DynamoRepository,
  KeyBuilder,
  isConditionalCheckFailure,
} from '../config/dynamodb';
import { logger } from '../utils/logger';

export type RateLimitCategory = 'auth' | 'expensive' | 'writes' | 'general';

export interface RateLimitRule {
  limit: number;
  windowSeconds: number;
}

export const DEFAULT_RATE_LIMITS: Record<RateLimitCategory, RateLimitRule> = {
  auth: { limit: 30, windowSeconds: 60 },
  expensive: { limit: 20, windowSeconds: 60 },
  writes: { limit: 60, windowSeconds: 60 },
  general: { limit: 120, windowSeconds: 60 },
};

export interface DynamoRateLimiterOptions {
  repository?: DynamoRepository;
  limits?: Partial<Record<RateLimitCategory, RateLimitRule>>;
  nowFn?: () => number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  category: RateLimitCategory;
}

export function hashRateLimitIdentifier(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

function normalizeApiPath(rawPath: string): string {
  const withoutQuery = rawPath.split('?')[0] ?? rawPath;
  const withoutPrefix = withoutQuery.startsWith('/api/v1')
    ? withoutQuery.slice('/api/v1'.length)
    : withoutQuery;
  return (withoutPrefix || '/').toLowerCase();
}

export function classifyRateLimitCategory(
  method: string,
  path: string,
): RateLimitCategory {
  const normalized = normalizeApiPath(path);
  if (normalized.startsWith('/auth')) {
    return 'auth';
  }
  if (
    normalized === '/health/ready' ||
    normalized.startsWith('/matching/recommend') ||
    normalized.startsWith('/nearby') ||
    normalized.startsWith('/centres/nearby') ||
    normalized.startsWith('/volunteers/nearby') ||
    normalized.startsWith('/donations/upload-url') ||
    normalized.startsWith('/routes/optimize')
  ) {
    return 'expensive';
  }
  const upperMethod = method.toUpperCase();
  if (
    upperMethod === 'POST' ||
    upperMethod === 'PUT' ||
    upperMethod === 'PATCH' ||
    upperMethod === 'DELETE'
  ) {
    return 'writes';
  }
  return 'general';
}

/**
 * Distributed DynamoDB-backed fixed-window rate limiter.
 * - Never uses process-local / in-memory counters.
 * - Atomic conditional UpdateItem ensures consistency across concurrent Lambda instances.
 * - Window key (`SK = WINDOW#<windowStartSec>`) guarantees correctness without relying on
 *   immediate DynamoDB TTL deletion.
 */
export class DynamoRateLimiter {
  private readonly repo: DynamoRepository;
  private readonly limits: Record<RateLimitCategory, RateLimitRule>;
  private readonly nowFn: () => number;

  constructor(options?: DynamoRateLimiterOptions) {
    this.repo = options?.repository ?? new DynamoRepository();
    this.limits = {
      ...DEFAULT_RATE_LIMITS,
      ...options?.limits,
    };
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  async consume(
    category: RateLimitCategory,
    rawIdentifier: string,
  ): Promise<RateLimitCheckResult> {
    const rule = this.limits[category];
    const nowSec = Math.floor(this.nowFn() / 1000);
    const windowStartSec = Math.floor(nowSec / rule.windowSeconds) * rule.windowSeconds;
    const windowEndSec = windowStartSec + rule.windowSeconds;
    const retryAfterSeconds = Math.max(1, windowEndSec - nowSec);
    const identifierHash = hashRateLimitIdentifier(rawIdentifier);
    const key = KeyBuilder.rateLimit(category, identifierHash, windowStartSec);
    const ttl = windowEndSec + 60;

    try {
      const response = await this.repo.updateItem(key, {
        UpdateExpression:
          'SET entityType = :entityType, category = :category, windowEnd = :windowEnd, #ttl = :ttl, #count = if_not_exists(#count, :zero) + :inc',
        ConditionExpression: 'attribute_not_exists(#count) OR #count < :limit',
        ExpressionAttributeNames: {
          '#count': 'count',
          '#ttl': 'ttl',
        },
        ExpressionAttributeValues: {
          ':entityType': 'RATE_LIMIT',
          ':category': category,
          ':windowEnd': windowEndSec,
          ':ttl': ttl,
          ':zero': 0,
          ':inc': 1,
          ':limit': rule.limit,
        },
        ReturnValues: 'ALL_NEW',
      });

      const currentCount = Number(
        (response?.Attributes as { count?: number } | undefined)?.count ?? 1,
      );
      return {
        allowed: true,
        limit: rule.limit,
        remaining: Math.max(0, rule.limit - currentCount),
        retryAfterSeconds,
        category,
      };
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        return {
          allowed: false,
          limit: rule.limit,
          remaining: 0,
          retryAfterSeconds,
          category,
        };
      }
      throw error;
    }
  }
}

/**
 * Applies the rate limit once per request.
 * Uses verified `req.user.userId` when authenticated; otherwise falls back to client IP.
 * Never trusts client-supplied user ID headers or query parameters.
 * Returns `false` if a 429 or 503 response was already sent.
 */
export async function applyRateLimit(
  req: Request,
  res: Response,
  limiter: DynamoRateLimiter,
  options?: { categoryOverride?: RateLimitCategory },
): Promise<boolean> {
  if (req.rateLimitApplied) {
    return true;
  }
  req.rateLimitApplied = true;

  const fullPath = req.originalUrl || `${req.baseUrl}${req.path}`;
  const category =
    options?.categoryOverride ?? classifyRateLimitCategory(req.method, fullPath);
  const identifier = req.user?.userId
    ? `user:${req.user.userId}`
    : `ip:${req.ip ?? req.socket?.remoteAddress ?? 'unknown'}`;

  try {
    const result = await limiter.consume(category, identifier);
    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      logger.warn('Rate limit exceeded', {
        category: result.category,
        limit: result.limit,
        retryAfterSeconds: result.retryAfterSeconds,
      });
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please retry after the cooldown window.',
        },
      });
      return false;
    }

    return true;
  } catch (error) {
    // Fail closed: do not allow unlimited requests when rate-limit storage fails.
    logger.error('Rate limiter storage failure', {
      category,
      error,
    });
    res.status(503).json({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Rate limiting service temporarily unavailable',
      },
    });
    return false;
  }
}

/**
 * Attaches the DynamoDB rate limiter to `req` without consuming a token yet.
 * `authenticate()` invokes `applyRateLimit()` using the verified `req.user.userId` on
 * success, or IP-based `auth` rate limiting when authentication is missing/fails.
 */
export function attachRateLimiter(options?: {
  limiter?: DynamoRateLimiter;
  enabled?: boolean;
}): RequestHandler {
  if (options?.enabled === false) {
    return (_req, _res, next) => next();
  }
  const limiter = options?.limiter ?? new DynamoRateLimiter();
  return (req: Request, _res: Response, next: NextFunction): void => {
    req.rateLimiter = limiter;
    next();
  };
}

export function createRateLimitMiddleware(options?: {
  limiter?: DynamoRateLimiter;
  enabled?: boolean;
}): RequestHandler {
  if (options?.enabled === false) {
    return (_req, _res, next) => next();
  }

  const limiter = options?.limiter ?? new DynamoRateLimiter();

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // Skip liveness probe so uptime checks are never blocked by application rate limits.
    if (normalizeApiPath(req.originalUrl || req.path) === '/health' && req.method === 'GET') {
      next();
      return;
    }

    const allowed = await applyRateLimit(req, res, limiter);
    if (allowed) {
      next();
    }
  };
}
