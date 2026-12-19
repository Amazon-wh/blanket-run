import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoRepository, KeyBuilder } from '../../config/dynamodb';
import { logger } from '../../utils/logger';
import { EventIdempotencyStore } from './events.idempotency';
import type { DomainEventDetail } from './events.types';

const CONSUMER_NAME = 'heatmap-refresh';
const CONTRIBUTION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

export interface HeatmapProcessorResult {
  processed: boolean;
  reason?: 'duplicate' | 'irrelevant' | 'in_progress';
  geohash?: string;
}

/**
 * Returns true ONLY when the transaction was cancelled specifically because item 0
 * (the deterministic contribution marker Put) failed `attribute_not_exists(PK)`.
 * Transient conflicts (`TransactionConflict`, throttling, etc.) return false so callers
 * re-throw and let EventBridge retry.
 */
function isDuplicateContributionError(error: unknown): boolean {
  if (
    error instanceof TransactionCanceledException ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      error.name === 'TransactionCanceledException')
  ) {
    const reasons = (
      error as { CancellationReasons?: Array<{ Code?: string }> }
    ).CancellationReasons;
    if (!Array.isArray(reasons) || reasons.length === 0) {
      return false;
    }
    return reasons[0]?.Code === 'ConditionalCheckFailed';
  }
  return false;
}

/**
 * Asynchronous, idempotent heatmap aggregation processor using:
 * 1. State-based consumer idempotency leases (`IN_PROGRESS` / `COMPLETED`).
 * 2. An atomic DynamoDB `TransactWriteItems` inserting a deterministic contribution
 *    marker (`HEATMAP#CELL#<geohash> / CONTRIBUTION#<consumer>#<eventId>`) with
 *    `attribute_not_exists(PK)` alongside incrementing `SUMMARY.eventCount`.
 *
 * All writes use the `HEATMAP#` prefix, which the DynamoDB Stream mapper ignores so
 * updates never create an infinite event loop.
 */
export class HeatmapProcessor {
  private readonly db: DynamoRepository;
  private readonly tableName: string;
  private readonly idempotency: EventIdempotencyStore;

  constructor(db = new DynamoRepository(), idempotency?: EventIdempotencyStore) {
    this.db = db;
    this.tableName = db.getTableName();
    this.idempotency = idempotency ?? new EventIdempotencyStore(db);
  }

  async process(detail: DomainEventDetail): Promise<HeatmapProcessorResult> {
    if (!detail.geohash) {
      return { processed: false, reason: 'irrelevant' };
    }

    const relevantEvents = new Set([
      'shelter.request.changed',
      'inventory.changed',
      'volunteer.changed',
      'delivery.changed',
    ]);
    if (!relevantEvents.has(detail.event)) {
      return { processed: false, reason: 'irrelevant' };
    }

    const claimStatus = await this.idempotency.claim(detail.eventId, CONSUMER_NAME);
    if (claimStatus === 'completed') {
      logger.debug('Skipped completed duplicate heatmap event', { eventId: detail.eventId });
      return { processed: false, reason: 'duplicate', geohash: detail.geohash };
    }
    if (claimStatus === 'in_progress') {
      throw new Error(`Heatmap event ${detail.eventId} is currently in progress`);
    }

    let alreadyApplied = false;
    try {
      const markerKey = KeyBuilder.heatmapContribution(
        detail.geohash,
        detail.eventId,
        CONSUMER_NAME,
      );
      const cellKey = KeyBuilder.heatmapCell(detail.geohash);
      const ttl = Math.floor(Date.now() / 1000) + CONTRIBUTION_TTL_SECONDS;

      try {
        await this.db.transactWrite([
          {
            Put: {
              TableName: this.tableName,
              Item: {
                ...markerKey,
                entityType: 'HEATMAP_CONTRIBUTION',
                eventId: detail.eventId,
                consumer: CONSUMER_NAME,
                geohash: detail.geohash,
                createdAt: detail.timestamp,
                ttl,
              },
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          {
            Update: {
              TableName: this.tableName,
              Key: cellKey,
              UpdateExpression:
                'SET entityType = :entityType, geohash = :geohash, lastEventId = :eventId, lastEventType = :eventType, updatedAt = :updatedAt, eventCount = if_not_exists(eventCount, :zero) + :inc',
              ExpressionAttributeValues: {
                ':entityType': 'HEATMAP_CELL',
                ':geohash': detail.geohash,
                ':eventId': detail.eventId,
                ':eventType': detail.event,
                ':updatedAt': detail.timestamp,
                ':zero': 0,
                ':inc': 1,
              },
            },
          },
        ]);
      } catch (txError) {
        if (!isDuplicateContributionError(txError)) {
          throw txError;
        }
        // Contribution marker already committed during a prior attempt before crash/retry.
        alreadyApplied = true;
      }

      await this.idempotency.complete(detail.eventId, CONSUMER_NAME);
    } catch (error) {
      await this.idempotency.release(detail.eventId, CONSUMER_NAME);
      throw error;
    }

    if (alreadyApplied) {
      logger.debug('Skipped duplicate heatmap contribution marker', {
        eventId: detail.eventId,
        geohash: detail.geohash,
      });
      return { processed: false, reason: 'duplicate', geohash: detail.geohash };
    }

    logger.info('Heatmap cell refreshed', {
      eventId: detail.eventId,
      geohash: detail.geohash,
      event: detail.event,
    });

    return { processed: true, geohash: detail.geohash };
  }
}
