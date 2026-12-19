import { DynamoRepository, KeyBuilder, isConditionalCheckFailure } from '../../config/dynamodb';
import { DEFAULT_EVENT_IDEMPOTENCY_TTL_SECONDS } from './events.types';

export const DEFAULT_LEASE_DURATION_MS = 60_000; // 60 seconds

export type EventClaimStatus = 'claimed' | 'completed' | 'in_progress';

export interface IdempotencyRecord {
  PK: string;
  SK: string;
  eventId: string;
  consumer: string;
  status: 'IN_PROGRESS' | 'COMPLETED';
  startedAt: string;
  leaseExpiresAt?: string;
  leaseExpiresAtMs?: number;
  completedAt?: string;
  ttl?: number;
}

/**
 * State-based at-least-once idempotency guard with recoverable `IN_PROGRESS` leases.
 * - Initial claim writes `status = 'IN_PROGRESS'` with a short `leaseExpiresAt` (no 7-day TTL yet).
 * - If another worker holds an active lease, `claim` returns `'in_progress'`.
 * - If a previous worker crashed and its lease expired, a retry can reclaim it atomically.
 * - `complete` transitions the record to `'COMPLETED'` and applies the 7-day TTL.
 * - `release` removes an `'IN_PROGRESS'` record on caught errors so retries can run immediately.
 *
 * Note: This does NOT guarantee exactly-once execution if a crash occurs between an
 * external side effect and `complete()`. Downstream writes must remain idempotent.
 */
export class EventIdempotencyStore {
  private readonly db: DynamoRepository;
  private readonly ttlSeconds: number;
  private readonly leaseDurationMs: number;
  private readonly nowFn: () => number;

  constructor(
    db = new DynamoRepository(),
    options?:
      | number
      | {
          ttlSeconds?: number;
          leaseDurationMs?: number;
          nowFn?: () => number;
        },
  ) {
    this.db = db;
    if (typeof options === 'number') {
      this.ttlSeconds = options;
      this.leaseDurationMs = DEFAULT_LEASE_DURATION_MS;
      this.nowFn = () => Date.now();
    } else {
      this.ttlSeconds = options?.ttlSeconds ?? DEFAULT_EVENT_IDEMPOTENCY_TTL_SECONDS;
      this.leaseDurationMs = options?.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS;
      this.nowFn = options?.nowFn ?? (() => Date.now());
    }
  }

  async claim(eventId: string, consumerName: string): Promise<EventClaimStatus> {
    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    const leaseExpiresAtMs = nowMs + this.leaseDurationMs;
    const leaseExpiresAt = new Date(leaseExpiresAtMs).toISOString();
    const key = KeyBuilder.eventIdempotency(eventId, consumerName);

    try {
      await this.db.putItem(
        {
          ...key,
          entityType: 'EVENT_IDEMPOTENCY',
          eventId,
          consumer: consumerName,
          status: 'IN_PROGRESS',
          startedAt: nowIso,
          leaseExpiresAt,
          leaseExpiresAtMs,
        },
        {
          ConditionExpression:
            'attribute_not_exists(PK) OR (#status = :inProgress AND leaseExpiresAtMs <= :nowMs)',
          ExpressionAttributeNames: {
            '#status': 'status',
          },
          ExpressionAttributeValues: {
            ':inProgress': 'IN_PROGRESS',
            ':nowMs': nowMs,
          },
        },
      );
      return 'claimed';
    } catch (error) {
      if (!isConditionalCheckFailure(error)) {
        throw error;
      }
      const existing = await this.db.getItem<IdempotencyRecord & Record<string, unknown>>(key);
      if (existing?.status === 'COMPLETED') {
        return 'completed';
      }
      return 'in_progress';
    }
  }

  async complete(eventId: string, consumerName: string): Promise<void> {
    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    const ttl = Math.floor(nowMs / 1000) + this.ttlSeconds;
    const key = KeyBuilder.eventIdempotency(eventId, consumerName);

    await this.db.updateItem(key, {
      UpdateExpression:
        'SET #status = :completed, completedAt = :now, #ttl = :ttl REMOVE leaseExpiresAt, leaseExpiresAtMs',
      ConditionExpression: '#status = :inProgress',
      ExpressionAttributeNames: {
        '#status': 'status',
        '#ttl': 'ttl',
      },
      ExpressionAttributeValues: {
        ':completed': 'COMPLETED',
        ':inProgress': 'IN_PROGRESS',
        ':now': nowIso,
        ':ttl': ttl,
      },
    });
  }

  async release(eventId: string, consumerName: string): Promise<void> {
    const key = KeyBuilder.eventIdempotency(eventId, consumerName);
    try {
      await this.db.deleteItem(key, {
        ConditionExpression: '#status = :inProgress',
        ExpressionAttributeNames: {
          '#status': 'status',
        },
        ExpressionAttributeValues: {
          ':inProgress': 'IN_PROGRESS',
        },
      });
    } catch (error) {
      if (isConditionalCheckFailure(error)) {
        return;
      }
      throw error;
    }
  }
}
