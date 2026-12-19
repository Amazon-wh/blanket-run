import { DynamoRepository, KeyBuilder, isConditionalCheckFailure } from '../../config/dynamodb';
import { logger } from '../../utils/logger';
import type { RealtimeService } from '../realtime/realtime.service';
import type { RealtimeRoom } from '../realtime/realtime.types';
import { EventIdempotencyStore } from './events.idempotency';
import type { DomainEventDetail } from './events.types';

const CONSUMER_NAME = 'notification-dispatch';
const NOTIFICATION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

export interface NotificationProcessorResult {
  processed: boolean;
  reason?: 'duplicate' | 'in_progress';
  storedCount: number;
  emittedRooms: RealtimeRoom[];
}

/**
 * Asynchronous, idempotent notification processor using state-based leases.
 * - Durable per-user notifications use deterministic keys (`NOTIFICATION#<userId>` /
 *   `EVENT#<timestamp>#<eventId>`) with `attribute_not_exists(PK)` so retries never
 *   create duplicate notification records even after a crash between write and `complete()`.
 * - WebSocket delivery is best-effort because durable notifications remain queryable.
 */
export class NotificationProcessor {
  private readonly db: DynamoRepository;
  private readonly idempotency: EventIdempotencyStore;
  private readonly realtimeService?: RealtimeService;

  constructor(
    db = new DynamoRepository(),
    options?: {
      idempotency?: EventIdempotencyStore;
      realtimeService?: RealtimeService;
    },
  ) {
    this.db = db;
    this.idempotency = options?.idempotency ?? new EventIdempotencyStore(db);
    this.realtimeService = options?.realtimeService;
  }

  async process(detail: DomainEventDetail): Promise<NotificationProcessorResult> {
    const claimStatus = await this.idempotency.claim(detail.eventId, CONSUMER_NAME);
    if (claimStatus === 'completed') {
      logger.debug('Skipped completed duplicate notification event', { eventId: detail.eventId });
      return { processed: false, reason: 'duplicate', storedCount: 0, emittedRooms: [] };
    }
    if (claimStatus === 'in_progress') {
      throw new Error(`Notification event ${detail.eventId} is currently in progress`);
    }

    const emittedRooms: RealtimeRoom[] = [];
    let storedCount = 0;

    try {
      const ttl = Math.floor(Date.now() / 1000) + NOTIFICATION_TTL_SECONDS;

      for (const userId of detail.notifyUserIds) {
        try {
          await this.db.putItem(
            {
              ...KeyBuilder.notification(userId, detail.timestamp, detail.eventId),
              entityType: 'NOTIFICATION',
              notificationId: detail.eventId,
              userId,
              event: detail.event,
              status: detail.status ?? null,
              read: false,
              createdAt: detail.timestamp,
              ttl,
            },
            { ConditionExpression: 'attribute_not_exists(PK)' },
          );
          storedCount += 1;
        } catch (error) {
          if (!isConditionalCheckFailure(error)) {
            throw error;
          }
          // Already persisted during a prior attempt before crash/retry; do not duplicate.
        }
      }

      if (this.realtimeService) {
        const payload = {
          entityType: detail.entityType,
          operation: detail.operation,
          ...(detail.centerId ? { centerId: detail.centerId } : {}),
          ...(detail.shelterId ? { shelterId: detail.shelterId } : {}),
          ...(detail.volunteerId ? { volunteerId: detail.volunteerId } : {}),
          ...(detail.donationId ? { donationId: detail.donationId } : {}),
          ...(detail.requestId ? { requestId: detail.requestId } : {}),
          ...(detail.bundleId ? { bundleId: detail.bundleId } : {}),
          ...(detail.reservationId ? { reservationId: detail.reservationId } : {}),
          ...(detail.deliveryId ? { deliveryId: detail.deliveryId } : {}),
          ...(detail.status ? { status: detail.status } : {}),
          ...(detail.urgency ? { urgency: detail.urgency } : {}),
          ...(detail.geohash ? { geohash: detail.geohash } : {}),
          ...(detail.latitude !== undefined ? { latitude: detail.latitude } : {}),
          ...(detail.longitude !== undefined ? { longitude: detail.longitude } : {}),
        };

        if (detail.entityType === 'STOCK' || detail.entityType === 'REQUEST') {
          await this.realtimeService.emit({
            room: 'admins',
            event: 'heatmap.updated',
            eventId: detail.eventId,
            timestamp: detail.timestamp,
            version: detail.version,
            data: { layer: detail.entityType === 'STOCK' ? 'supply' : 'demand' },
          });
        }

        for (const room of detail.targetRooms) {
          try {
            await this.realtimeService.emit({
              room,
              event: detail.event,
              eventId: detail.eventId,
              timestamp: detail.timestamp,
              version: detail.version,
              data: payload,
            });
            emittedRooms.push(room);
          } catch (error) {
            // Best-effort realtime delivery; durable notification records are already saved.
            logger.warn('Best-effort realtime emit failed for notification event', {
              eventId: detail.eventId,
              room,
              errorName: error instanceof Error ? error.name : 'UnknownError',
            });
          }
        }
      }

      await this.idempotency.complete(detail.eventId, CONSUMER_NAME);
    } catch (error) {
      await this.idempotency.release(detail.eventId, CONSUMER_NAME);
      throw error;
    }

    logger.info('Notification event processed', {
      eventId: detail.eventId,
      event: detail.event,
      storedCount,
      roomCount: emittedRooms.length,
    });

    return {
      processed: true,
      storedCount,
      emittedRooms,
    };
  }
}
