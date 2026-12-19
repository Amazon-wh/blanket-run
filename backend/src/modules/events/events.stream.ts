import { createHash } from 'node:crypto';
import type { DynamoDBRecord } from 'aws-lambda';
import { unmarshall } from '@aws-sdk/util-dynamodb';
import type { AttributeValue } from '@aws-sdk/client-dynamodb';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import { getEnv } from '../../config/env';
import { logger } from '../../utils/logger';
import type { RealtimeRoom } from '../realtime/realtime.types';
import {
  DOMAIN_EVENT_SOURCE,
  DOMAIN_EVENT_VERSION,
  type DomainEventDetail,
  type DomainEventDetailType,
} from './events.types';

export interface EventBridgeClientLike {
  send(command: PutEventsCommand): Promise<{
    FailedEntryCount?: number;
    Entries?: Array<{ EventId?: string; ErrorCode?: string; ErrorMessage?: string }>;
  }>;
}

/**
 * Prefixes produced by realtime/event consumers themselves.
 * Filtering them out prevents infinite DynamoDB Stream -> EventBridge -> DynamoDB loops.
 */
const IGNORED_PK_PREFIXES = [
  'CONNECTION#',
  'ROOM#',
  'IDEMPOTENCY#',
  'HEATMAP#',
  'NOTIFICATION#',
];

function asRecord(image?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!image) return undefined;
  return unmarshall(image as Record<string, AttributeValue>);
}

function stableEventId(record: DynamoDBRecord, pk: string, sk: string): string {
  if (record.eventID) {
    return record.eventID;
  }
  const seq = record.dynamodb?.SequenceNumber ?? '';
  const op = record.eventName ?? '';
  return createHash('sha256').update(`${op}|${pk}|${sk}|${seq}`).digest('hex').slice(0, 32);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function mapStreamRecordToDomainEvent(record: DynamoDBRecord): DomainEventDetail | null {
  const op = record.eventName;
  if (op !== 'INSERT' && op !== 'MODIFY' && op !== 'REMOVE') {
    return null;
  }

  const newImage = asRecord(record.dynamodb?.NewImage as Record<string, unknown> | undefined);
  const oldImage = asRecord(record.dynamodb?.OldImage as Record<string, unknown> | undefined);
  const current = newImage ?? oldImage;
  if (!current) {
    return null;
  }

  const pk = asString(current.PK);
  const sk = asString(current.SK);
  if (!pk || !sk) {
    return null;
  }

  if (IGNORED_PK_PREFIXES.some((prefix) => pk.startsWith(prefix))) {
    return null;
  }
  if (sk.startsWith('EVENT#') || sk.startsWith('STOCK_SOURCE#') || sk.startsWith('IDEMPOTENCY#')) {
    return null;
  }

  const timestamp = record.dynamodb?.ApproximateCreationDateTime
    ? new Date(record.dynamodb.ApproximateCreationDateTime * 1000).toISOString()
    : new Date().toISOString();
  const eventId = stableEventId(record, pk, sk);

  const rooms = new Set<RealtimeRoom>();
  const notifyUserIds = new Set<string>();
  let event: DomainEventDetailType | null = null;
  let entityType = asString(current.entityType) ?? 'UNKNOWN';

  const centerId = asString(current.centerId);
  const shelterId = asString(current.shelterId);
  const volunteerId = asString(current.volunteerId);
  const donationId = asString(current.donationId);
  const requestId = asString(current.requestId);
  const bundleId = asString(current.bundleId);
  const reservationId = asString(current.reservationId);
  const deliveryId = asString(current.deliveryId);
  const status = asString(current.status) ?? asString(current.availability);
  const urgency = asString(current.urgency);
  const geohash = asString(current.geohash);

  if (pk.startsWith('DONATION#') && sk === 'META') {
    event = 'donation.changed';
    entityType = 'DONATION';
    rooms.add('admins');
    if (centerId) rooms.add(`centre:${centerId}`);
    const donorId = asString(current.donorId);
    if (donorId) notifyUserIds.add(donorId);
  } else if (pk.startsWith('CENTER#') && sk.startsWith('STOCK#')) {
    event = 'inventory.changed';
    entityType = 'STOCK';
    rooms.add('admins');
    if (centerId) rooms.add(`centre:${centerId}`);
  } else if (pk.startsWith('BUNDLE#') && sk === 'META') {
    event = 'bundle.changed';
    entityType = 'BUNDLE';
    rooms.add('admins');
    if (centerId) rooms.add(`centre:${centerId}`);
  } else if (pk.startsWith('SHELTER#') && sk.startsWith('REQUEST#')) {
    event = 'shelter.request.changed';
    entityType = 'REQUEST';
    rooms.add('admins');
    if (shelterId) rooms.add(`shelter:${shelterId}`);
  } else if (pk.startsWith('RESERVATION#') && sk === 'META') {
    event = 'reservation.changed';
    entityType = 'RESERVATION';
    rooms.add('admins');
    if (centerId) rooms.add(`centre:${centerId}`);
    if (shelterId) rooms.add(`shelter:${shelterId}`);
    if (volunteerId) {
      rooms.add(`volunteer:${volunteerId}`);
      notifyUserIds.add(volunteerId);
    }
  } else if (pk.startsWith('DELIVERY#') && sk === 'META') {
    event = 'delivery.changed';
    entityType = 'DELIVERY';
    rooms.add('admins');
    if (centerId) rooms.add(`centre:${centerId}`);
    if (shelterId) rooms.add(`shelter:${shelterId}`);
    if (volunteerId) {
      rooms.add(`volunteer:${volunteerId}`);
      notifyUserIds.add(volunteerId);
    }
  } else if (pk.startsWith('VOLUNTEER#') && sk === 'PROFILE') {
    event = 'volunteer.changed';
    entityType = 'VOLUNTEER';
    rooms.add('admins');
    if (volunteerId) rooms.add(`volunteer:${volunteerId}`);
  }

  if (!event) {
    return null;
  }

  const prevAvailable = asNumber(oldImage?.available);
  const nextAvailable = asNumber(newImage?.available);
  const quantityDelta =
    prevAvailable !== undefined && nextAvailable !== undefined
      ? nextAvailable - prevAvailable
      : undefined;

  const lat = event === 'volunteer.changed' ? asNumber(current.latitude) : undefined;
  const lon = event === 'volunteer.changed' ? asNumber(current.longitude) : undefined;

  return {
    eventId,
    event,
    version: DOMAIN_EVENT_VERSION,
    timestamp,
    entityType,
    operation: op,
    ...(centerId ? { centerId } : {}),
    ...(shelterId ? { shelterId } : {}),
    ...(volunteerId ? { volunteerId } : {}),
    ...(donationId ? { donationId } : {}),
    ...(requestId ? { requestId } : {}),
    ...(bundleId ? { bundleId } : {}),
    ...(reservationId ? { reservationId } : {}),
    ...(deliveryId ? { deliveryId } : {}),
    ...(geohash ? { geohash } : {}),
    ...(status ? { status } : {}),
    ...(urgency ? { urgency } : {}),
    ...(quantityDelta !== undefined ? { quantityDelta } : {}),
    ...(lat !== undefined ? { latitude: lat } : {}),
    ...(lon !== undefined ? { longitude: lon } : {}),
    targetRooms: Array.from(rooms),
    notifyUserIds: Array.from(notifyUserIds),
  };
}

export async function publishDomainEvents(
  events: DomainEventDetail[],
  options?: {
    eventBusName?: string;
    client?: EventBridgeClientLike;
  },
): Promise<{ published: number; failed: number; failedEventIds: string[] }> {
  if (events.length === 0) {
    return { published: 0, failed: 0, failedEventIds: [] };
  }

  const env = getEnv();
  const busName = options?.eventBusName ?? env.EVENT_BUS_NAME;
  if (!busName) {
    throw new Error('EVENT_BUS_NAME is not configured');
  }

  const client = options?.client ?? new EventBridgeClient({ region: env.AWS_REGION });
  let published = 0;
  let failed = 0;
  const failedEventIds: string[] = [];

  // EventBridge PutEvents accepts at most 10 entries per request.
  for (let i = 0; i < events.length; i += 10) {
    const batch = events.slice(i, i + 10);
    let response: Awaited<ReturnType<EventBridgeClientLike['send']>>;
    try {
      response = await client.send(
        new PutEventsCommand({
          Entries: batch.map((detail) => ({
            EventBusName: busName,
            Source: DOMAIN_EVENT_SOURCE,
            DetailType: detail.event,
            Detail: JSON.stringify(detail),
            Time: new Date(detail.timestamp),
          })),
        }),
      );
    } catch (error) {
      logger.error('EventBridge PutEvents chunk threw an error', {
        busName,
        batchSize: batch.length,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
      for (const detail of batch) {
        failedEventIds.push(detail.eventId);
      }
      failed += batch.length;
      continue;
    }

    const entries = response?.Entries;
    if (!Array.isArray(entries) || entries.length !== batch.length) {
      // Malformed/incomplete response: treat the whole chunk as failed so nothing is silently lost.
      logger.error('EventBridge PutEvents returned malformed response entries', {
        busName,
        expected: batch.length,
        received: Array.isArray(entries) ? entries.length : 0,
      });
      for (const detail of batch) {
        failedEventIds.push(detail.eventId);
      }
      failed += batch.length;
      continue;
    }

    let chunkFailed = 0;
    for (let idx = 0; idx < batch.length; idx += 1) {
      const entry = entries[idx];
      if (entry?.ErrorCode || !entry?.EventId) {
        failedEventIds.push(batch[idx].eventId);
        chunkFailed += 1;
      }
    }

    failed += chunkFailed;
    published += batch.length - chunkFailed;

    if (chunkFailed > 0) {
      logger.error('EventBridge PutEvents partially failed', {
        busName,
        failedCount: chunkFailed,
        batchSize: batch.length,
      });
    }
  }

  return { published, failed, failedEventIds };
}
