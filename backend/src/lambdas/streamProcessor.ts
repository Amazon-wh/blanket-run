import type { Context, DynamoDBBatchResponse, DynamoDBStreamEvent } from 'aws-lambda';
import { logger } from '../utils/logger';
import { runWithRequestContext } from '../utils/requestContext';
import {
  mapStreamRecordToDomainEvent,
  publishDomainEvents,
  type EventBridgeClientLike,
} from '../modules/events/events.stream';
import type { DomainEventDetail } from '../modules/events/events.types';

export function createStreamProcessorHandler(options?: {
  eventBusName?: string;
  eventBridgeClient?: EventBridgeClientLike;
}) {
  return async (
    event: DynamoDBStreamEvent,
    context?: Context,
  ): Promise<DynamoDBBatchResponse> => {
    return runWithRequestContext(
      {
        awsRequestId: context?.awsRequestId,
        route: 'stream:dynamodb',
        method: 'STREAM',
      },
      async () => {
    const batchItemFailures: DynamoDBBatchResponse['batchItemFailures'] = [];
    const mapped: Array<{ seq?: string; detail: DomainEventDetail }> = [];

    for (const record of event.Records) {
      const seq = record.dynamodb?.SequenceNumber;
      try {
        const detail = mapStreamRecordToDomainEvent(record);
        if (detail) {
          mapped.push({ seq, detail });
        }
      } catch (error) {
        logger.error('Failed to map DynamoDB stream record', {
          eventID: record.eventID,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        });
        if (seq) {
          batchItemFailures.push({ itemIdentifier: seq });
        }
      }
    }

    if (mapped.length === 0) {
      return { batchItemFailures };
    }

    try {
      const result = await publishDomainEvents(
        mapped.map((m) => m.detail),
        {
          eventBusName: options?.eventBusName,
          client: options?.eventBridgeClient,
        },
      );

      if (result.failedEventIds.length > 0) {
        const failedSet = new Set(result.failedEventIds);
        for (const item of mapped) {
          if (failedSet.has(item.detail.eventId) && item.seq) {
            batchItemFailures.push({ itemIdentifier: item.seq });
          }
        }
      }

      logger.info('Processed DynamoDB stream batch', {
        totalRecords: event.Records.length,
        published: result.published,
        failed: result.failed,
      });
    } catch (error) {
      logger.error('Failed to publish stream batch to EventBridge', {
        count: mapped.length,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
      for (const item of mapped) {
        if (item.seq) {
          batchItemFailures.push({ itemIdentifier: item.seq });
        }
      }
    }

    return { batchItemFailures };
      },
    );
  };
}

export const handler = createStreamProcessorHandler();
