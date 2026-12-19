import { describe, expect, it, vi } from 'vitest';
import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import type { DynamoDBRecord, DynamoDBStreamEvent, EventBridgeEvent } from 'aws-lambda';
import { marshall } from '@aws-sdk/util-dynamodb';
import type { DynamoRepository } from '../../src/config/dynamodb';
import { KeyBuilder } from '../../src/config/dynamodb';
import { InMemoryDynamoRepository } from '../helpers/inMemoryDynamo';
import { createEventProcessorHandler } from '../../src/lambdas/eventProcessor';
import { createStreamProcessorHandler } from '../../src/lambdas/streamProcessor';
import { HeatmapProcessor } from '../../src/modules/events/events.heatmap';
import { EventIdempotencyStore } from '../../src/modules/events/events.idempotency';
import { NotificationProcessor } from '../../src/modules/events/events.notifications';
import {
  mapStreamRecordToDomainEvent,
  publishDomainEvents,
  type EventBridgeClientLike,
} from '../../src/modules/events/events.stream';
import type { DomainEventDetail } from '../../src/modules/events/events.types';
import { RealtimeRepository } from '../../src/modules/realtime/realtime.repository';
import { RealtimeService } from '../../src/modules/realtime/realtime.service';

function makeStreamRecord(
  eventID: string,
  eventName: 'INSERT' | 'MODIFY' | 'REMOVE',
  newItem: Record<string, unknown>,
  seq = '100',
): DynamoDBRecord {
  return {
    eventID,
    eventName,
    dynamodb: {
      SequenceNumber: seq,
      ApproximateCreationDateTime: Math.floor(Date.now() / 1000),
      NewImage: marshall(newItem) as Record<string, Record<string, unknown>>,
    },
  };
}

function makeDomainDetail(overrides?: Partial<DomainEventDetail>): DomainEventDetail {
  return {
    eventId: 'ev-vol-123',
    event: 'volunteer.changed',
    version: 1,
    timestamp: '2026-12-19T12:00:00.000Z',
    entityType: 'VOLUNTEER',
    operation: 'MODIFY',
    volunteerId: 'v-1',
    geohash: 'tus99',
    status: 'AVAILABLE',
    latitude: 25.5941,
    longitude: 85.1376,
    targetRooms: ['volunteer:v-1'],
    notifyUserIds: ['v-1'],
    ...overrides,
  };
}

describe('DynamoDB Streams & EventBridge async processing', () => {
  it.each([
    ['STOCK', 'inventory.changed', 'supply'],
    ['REQUEST', 'shelter.request.changed', 'demand'],
  ] as const)('publishes an admin heatmap refresh for %s without a geohash', async (entityType, event, layer) => {
    const db = new InMemoryDynamoRepository() as unknown as DynamoRepository;
    const service = new RealtimeService();
    const publish = vi.spyOn(service, 'emit').mockResolvedValue(undefined as never);
    const consumer = new NotificationProcessor(db, { realtimeService: service });
    const detail = makeDomainDetail({ entityType, event, targetRooms: [], notifyUserIds: [] });
    delete detail.geohash;

    await consumer.process(detail);
    await consumer.process(detail);

    expect(publish).toHaveBeenCalledExactlyOnceWith({
      room: 'admins', event: 'heatmap.updated', eventId: detail.eventId,
      timestamp: detail.timestamp, version: detail.version, data: { layer },
    });
  });

  it('maps domain records and ignores internal/loop-prone items safely', () => {
    const ignoredItems = [
      { PK: 'CONNECTION#c1', SK: 'METADATA' },
      { PK: 'ROOM#admins', SK: 'CONNECTION#c1' },
      { PK: 'IDEMPOTENCY#EVENT#e1', SK: 'CONSUMER#heatmap-refresh' },
      { PK: 'HEATMAP#CELL#tus99', SK: 'SUMMARY' },
      { PK: 'NOTIFICATION#u1', SK: 'EVENT#2026-12-19#e1' },
      { PK: 'DONATION#D1', SK: 'EVENT#2026-12-19#ev1' },
      { PK: 'CENTER#C101', SK: 'STOCK_SOURCE#DONATION#D1#BLANKET' },
    ];

    for (const item of ignoredItems) {
      expect(mapStreamRecordToDomainEvent(makeStreamRecord('ev-ignore', 'INSERT', item))).toBeNull();
    }

    const mapped = mapStreamRecordToDomainEvent(
      makeStreamRecord('ev-don-1', 'INSERT', {
        PK: 'DONATION#D1',
        SK: 'META',
        donationId: 'D1',
        donorId: 'donor-1',
        centerId: 'C101',
        status: 'CREATED',
      }),
    );

    expect(mapped).not.toBeNull();
    expect(mapped?.event).toBe('donation.changed');
    expect(mapped?.eventId).toBe('ev-don-1');
    expect(mapped?.targetRooms).toContain('admins');
    expect(mapped?.targetRooms).toContain('centre:C101');
    expect(mapped?.notifyUserIds).toEqual(['donor-1']);
  });

  it('supports state-based idempotency leases: claim, active duplicate, expiry reclaim, completion, release, and concurrency', async () => {
    let nowMs = Date.parse('2026-12-19T12:00:00.000Z');
    const db = new InMemoryDynamoRepository();
    const store = new EventIdempotencyStore(db as unknown as DynamoRepository, {
      leaseDurationMs: 60_000,
      ttlSeconds: 7 * 24 * 60 * 60,
      nowFn: () => nowMs,
    });

    // Initial claim
    expect(await store.claim('ev-1', 'heatmap-refresh')).toBe('claimed');
    const inProgress = await db.getItem<Record<string, unknown>>(
      KeyBuilder.eventIdempotency('ev-1', 'heatmap-refresh'),
    );
    expect(inProgress?.status).toBe('IN_PROGRESS');
    expect(inProgress?.ttl).toBeUndefined(); // TTL applied only on completion

    // Duplicate while lease is active
    expect(await store.claim('ev-1', 'heatmap-refresh')).toBe('in_progress');

    // Independent consumer can claim the same eventId simultaneously
    expect(await store.claim('ev-1', 'notification-dispatch')).toBe('claimed');

    // Reclaim after lease expires
    nowMs += 61_000;
    expect(await store.claim('ev-1', 'heatmap-refresh')).toBe('claimed');

    // Release on failure enables immediate retry
    await store.release('ev-1', 'heatmap-refresh');
    expect(await store.claim('ev-1', 'heatmap-refresh')).toBe('claimed');

    // Completion marks COMPLETED and sets 7-day TTL
    await store.complete('ev-1', 'heatmap-refresh');
    const completed = await db.getItem<Record<string, unknown>>(
      KeyBuilder.eventIdempotency('ev-1', 'heatmap-refresh'),
    );
    expect(completed?.status).toBe('COMPLETED');
    expect(typeof completed?.ttl).toBe('number');
    expect(completed?.leaseExpiresAt).toBeUndefined();

    // Completed event stays deduplicated even after lease window passes
    nowMs += 120_000;
    expect(await store.claim('ev-1', 'heatmap-refresh')).toBe('completed');

    // Concurrent claims allow exactly one winner
    const results = await Promise.all([
      store.claim('ev-race', 'heatmap-refresh'),
      store.claim('ev-race', 'heatmap-refresh'),
      store.claim('ev-race', 'heatmap-refresh'),
    ]);
    expect(results.filter((r) => r === 'claimed').length).toBe(1);
    expect(results.filter((r) => r === 'in_progress').length).toBe(2);
  });

  it('prevents duplicate notifications on crash between write and complete, and retries cleanly after failure', async () => {
    const db = new InMemoryDynamoRepository();
    const dynamoRepo = db as unknown as DynamoRepository;
    let nowMs = Date.parse('2026-12-19T12:00:00.000Z');
    const idempotency = new EventIdempotencyStore(dynamoRepo, {
      leaseDurationMs: 30_000,
      nowFn: () => nowMs,
    });

    const detail = makeDomainDetail({ eventId: 'ev-crash-1' });

    // Simulate a crash after the notification was persisted while lease was IN_PROGRESS
    expect(await idempotency.claim(detail.eventId, 'notification-dispatch')).toBe('claimed');
    await dynamoRepo.putItem({
      ...KeyBuilder.notification('v-1', detail.timestamp, detail.eventId),
      entityType: 'NOTIFICATION',
      notificationId: detail.eventId,
      userId: 'v-1',
      event: detail.event,
      read: false,
      createdAt: detail.timestamp,
      ttl: Math.floor(nowMs / 1000) + 3600,
    });

    const notifications = new NotificationProcessor(dynamoRepo, { idempotency });

    // Active lease causes retryable error instead of dropping event
    await expect(notifications.process(detail)).rejects.toThrow(/in progress/i);

    // After lease expires, retry reclaims cleanly, skips duplicate notification write, and completes
    nowMs += 31_000;
    const recovered = await notifications.process(detail);
    expect(recovered.processed).toBe(true);
    expect(recovered.storedCount).toBe(0); // already written before simulated crash

    // Subsequent delivery sees COMPLETED duplicate
    const dup = await notifications.process(detail);
    expect(dup.processed).toBe(false);
    expect(dup.reason).toBe('duplicate');

    const stored = await db.queryItems({
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': 'NOTIFICATION#v-1' },
    });
    expect(stored.items.length).toBe(1);
  });

  it('maps only failed EventBridge entries (including across 10-entry chunks) to batchItemFailures', async () => {
    // 1. Single chunk: all succeed
    const allOkClient: EventBridgeClientLike = {
      send: vi.fn(async (cmd) => ({
        FailedEntryCount: 0,
        Entries: (cmd.input.Entries ?? []).map((_, idx) => ({ EventId: `eb-ok-${idx}` })),
      })),
    };
    const allOkHandler = createStreamProcessorHandler({
      eventBusName: 'test-bus',
      eventBridgeClient: allOkClient,
    });
    const okRes = await allOkHandler({
      Records: [
        makeStreamRecord('ev-1', 'INSERT', { PK: 'DONATION#D1', SK: 'META', donationId: 'D1' }, 'seq-1'),
        makeStreamRecord('ev-2', 'INSERT', { PK: 'DONATION#D2', SK: 'META', donationId: 'D2' }, 'seq-2'),
      ],
    });
    expect(okRes.batchItemFailures).toEqual([]);

    // 2. Multiple 10-entry chunks (13 records): fail entry 2 in chunk 1 and entries 0 & 2 in chunk 2
    let chunkCall = 0;
    const partialClient: EventBridgeClientLike = {
      send: vi.fn(async (cmd) => {
        chunkCall += 1;
        const len = (cmd.input.Entries ?? []).length;
        const entries = Array.from({ length: len }, (_, idx) => {
          if (chunkCall === 1 && idx === 2) {
            return { ErrorCode: 'InternalFailure', ErrorMessage: 'fail c1-2' };
          }
          if (chunkCall === 2 && (idx === 0 || idx === 2)) {
            return { ErrorCode: 'ThrottlingException', ErrorMessage: 'fail c2' };
          }
          return { EventId: `eb-${chunkCall}-${idx}` };
        });
        return {
          FailedEntryCount: entries.filter((e) => 'ErrorCode' in e).length,
          Entries: entries,
        };
      }),
    };
    const partialHandler = createStreamProcessorHandler({
      eventBusName: 'test-bus',
      eventBridgeClient: partialClient,
    });
    const records = Array.from({ length: 13 }, (_, idx) =>
      makeStreamRecord(
        `ev-${idx}`,
        'INSERT',
        { PK: `DONATION#D${idx}`, SK: 'META', donationId: `D${idx}` },
        `seq-${idx}`,
      ),
    );
    const partialRes = await partialHandler({ Records: records });
    expect(partialRes.batchItemFailures).toEqual([
      { itemIdentifier: 'seq-2' },
      { itemIdentifier: 'seq-10' },
      { itemIdentifier: 'seq-12' },
    ]);

    // 3. Malformed response treats entire chunk as failed so nothing is silently lost
    const malformedClient: EventBridgeClientLike = {
      send: vi.fn(async () => ({ FailedEntryCount: 1, Entries: undefined })),
    };
    const malformedResult = await publishDomainEvents(
      [makeDomainDetail({ eventId: 'ev-m1' }), makeDomainDetail({ eventId: 'ev-m2' })],
      { eventBusName: 'test-bus', client: malformedClient },
    );
    expect(malformedResult.failed).toBe(2);
    expect(malformedResult.failedEventIds).toEqual(['ev-m1', 'ev-m2']);
  });

  it('processes heatmap and notification events idempotently without duplicate side effects', async () => {
    const db = new InMemoryDynamoRepository();
    const dynamoRepo = db as unknown as DynamoRepository;
    const idempotency = new EventIdempotencyStore(dynamoRepo);
    const realtimeRepo = new RealtimeRepository(dynamoRepo);
    const sentPayloads: Array<Record<string, unknown>> = [];

    const realtimeService = new RealtimeService({
      repo: realtimeRepo,
      managementApiClient: {
        send: vi.fn(async (cmd) => {
          const data = (cmd as { input: { Data?: Uint8Array } }).input.Data;
          if (data) {
            sentPayloads.push(JSON.parse(Buffer.from(data).toString('utf8')) as Record<string, unknown>);
          }
          return {};
        }),
      },
    });

    await realtimeRepo.saveConnectionWithRooms(
      {
        connectionId: 'c-vol-1',
        userId: 'v-1',
        role: 'VOLUNTEER',
        volunteerId: 'v-1',
        authorizedRooms: ['volunteer:v-1'],
        isDispatcher: false,
        connectedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        ttl: Math.floor(Date.now() / 1000) + 3600,
      },
      [
        {
          room: 'volunteer:v-1',
          connectionId: 'c-vol-1',
          userId: 'v-1',
          role: 'VOLUNTEER',
          isDispatcher: false,
          joinedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          ttl: Math.floor(Date.now() / 1000) + 3600,
        },
      ],
    );

    const heatmap = new HeatmapProcessor(dynamoRepo, idempotency);
    const notifications = new NotificationProcessor(dynamoRepo, {
      idempotency,
      realtimeService,
    });
    const processor = createEventProcessorHandler({
      heatmapProcessor: heatmap,
      notificationProcessor: notifications,
    });

    const detail = makeDomainDetail();
    const ebEvent: EventBridgeEvent<string, DomainEventDetail> = {
      id: 'eb-1',
      version: '0',
      account: '439869877698',
      time: detail.timestamp,
      region: 'ap-south-1',
      source: 'blanket-run.domain',
      'detail-type': detail.event,
      resources: [],
      detail,
    };

    const first = await processor(ebEvent);
    const second = await processor(ebEvent);

    expect((first.heatmap as { processed: boolean }).processed).toBe(true);
    expect((first.notifications as { processed: boolean }).processed).toBe(true);
    expect((second.heatmap as { processed: boolean; reason?: string }).processed).toBe(false);
    expect((second.heatmap as { reason?: string }).reason).toBe('duplicate');
    expect((second.notifications as { processed: boolean; reason?: string }).processed).toBe(false);
    expect((second.notifications as { reason?: string }).reason).toBe('duplicate');

    expect(sentPayloads.length).toBe(1);
    const emittedData = sentPayloads[0].data as Record<string, unknown>;
    expect(emittedData.latitude).toBeUndefined();
    expect(emittedData.longitude).toBeUndefined();
    expect(emittedData.approximateCell).toBe('tus99');

    const malformed = await processor({
      ...ebEvent,
      detail: {} as DomainEventDetail,
    });
    expect((malformed.heatmap as { reason?: string }).reason).toBe('malformed');
  });

  it('prevents duplicate heatmap increments on crash, retry, and concurrency while surfacing transient transaction failures', async () => {
    let nowMs = Date.parse('2026-12-19T12:00:00.000Z');
    const db = new InMemoryDynamoRepository();
    const dynamoRepo = db as unknown as DynamoRepository;
    const idempotency = new EventIdempotencyStore(dynamoRepo, {
      leaseDurationMs: 30_000,
      nowFn: () => nowMs,
    });
    const heatmap = new HeatmapProcessor(dynamoRepo, idempotency);
    const cellKey = KeyBuilder.heatmapCell('tus99');

    // 1. First processing increments exactly once
    const ev1 = makeDomainDetail({ eventId: 'hm-ev-1', geohash: 'tus99' });
    const r1 = await heatmap.process(ev1);
    expect(r1.processed).toBe(true);
    expect((await db.getItem<{ eventCount: number }>(cellKey))?.eventCount).toBe(1);

    // 2. Reprocessing same event does not increment again
    const r2 = await heatmap.process(ev1);
    expect(r2.processed).toBe(false);
    expect(r2.reason).toBe('duplicate');
    expect((await db.getItem<{ eventCount: number }>(cellKey))?.eventCount).toBe(1);

    // 3. Different event for same cell increments independently
    const ev2 = makeDomainDetail({ eventId: 'hm-ev-2', geohash: 'tus99' });
    expect((await heatmap.process(ev2)).processed).toBe(true);
    expect((await db.getItem<{ eventCount: number }>(cellKey))?.eventCount).toBe(2);

    // 4. Simulated crash after transactWrite succeeded (marker + count=3) before idempotency.complete()
    const evCrash = makeDomainDetail({ eventId: 'hm-ev-crash', geohash: 'tus99' });
    expect(await idempotency.claim(evCrash.eventId, 'heatmap-refresh')).toBe('claimed');
    await dynamoRepo.transactWrite([
      {
        Put: {
          TableName: dynamoRepo.getTableName(),
          Item: {
            ...KeyBuilder.heatmapContribution('tus99', evCrash.eventId, 'heatmap-refresh'),
            entityType: 'HEATMAP_CONTRIBUTION',
            eventId: evCrash.eventId,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      {
        Update: {
          TableName: dynamoRepo.getTableName(),
          Key: cellKey,
          UpdateExpression: 'SET eventCount = if_not_exists(eventCount, :zero) + :inc',
          ExpressionAttributeValues: { ':zero': 0, ':inc': 1 },
        },
      },
    ]);
    expect((await db.getItem<{ eventCount: number }>(cellKey))?.eventCount).toBe(3);

    // Advance past lease expiration; retry sees existing marker, skips increment, and completes
    nowMs += 31_000;
    const recovered = await heatmap.process(evCrash);
    expect(recovered.processed).toBe(false);
    expect(recovered.reason).toBe('duplicate');
    expect((await db.getItem<{ eventCount: number }>(cellKey))?.eventCount).toBe(3);
    const idempRow = await db.getItem<{ status: string }>(
      KeyBuilder.eventIdempotency(evCrash.eventId, 'heatmap-refresh'),
    );
    expect(idempRow?.status).toBe('COMPLETED');

    // 5. Independent consumer (notification-dispatch) can still process the same eventId
    const notifications = new NotificationProcessor(dynamoRepo, { idempotency });
    expect((await notifications.process(evCrash)).processed).toBe(true);

    // 6. Concurrent duplicate processing increments at most once
    const evRace = makeDomainDetail({ eventId: 'hm-ev-race', geohash: 'tus99' });
    const raceOutcomes = await Promise.allSettled([
      heatmap.process(evRace),
      heatmap.process(evRace),
      heatmap.process(evRace),
    ]);
    expect(raceOutcomes.filter((o) => o.status === 'fulfilled').length).toBe(1);
    expect((await db.getItem<{ eventCount: number }>(cellKey))?.eventCount).toBe(4);

    // 7. Transient TransactionCanceledException (TransactionConflict) is re-thrown & releases lease
    const evTransient = makeDomainDetail({ eventId: 'hm-ev-transient', geohash: 'tus99' });
    const txSpy = vi.spyOn(dynamoRepo, 'transactWrite').mockRejectedValueOnce(
      new TransactionCanceledException({
        message: 'Transaction conflict',
        $metadata: {},
        CancellationReasons: [{ Code: 'TransactionConflict' }, { Code: 'None' }],
      }),
    );
    await expect(heatmap.process(evTransient)).rejects.toThrow(/Transaction conflict/i);
    txSpy.mockRestore();

    // Retry succeeds cleanly because lease was released
    const afterRetry = await heatmap.process(evTransient);
    expect(afterRetry.processed).toBe(true);
    expect((await db.getItem<{ eventCount: number }>(cellKey))?.eventCount).toBe(5);
  });
});
