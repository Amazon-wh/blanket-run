import type { Context, EventBridgeEvent } from 'aws-lambda';
import { logger } from '../utils/logger';
import { runWithRequestContext } from '../utils/requestContext';
import { HeatmapProcessor } from '../modules/events/events.heatmap';
import { NotificationProcessor } from '../modules/events/events.notifications';
import type { DomainEventDetail } from '../modules/events/events.types';
import { DonationPhotoOverviewProcessor } from '../modules/donations/photo-overview.service';
import { realtime } from '../modules/realtime/realtime.service';

export function createEventProcessorHandler(options?: {
  heatmapProcessor?: HeatmapProcessor;
  notificationProcessor?: NotificationProcessor;
  photoOverviewProcessor?: Pick<DonationPhotoOverviewProcessor, 'process'>;
}) {
  const photoOverview = options?.photoOverviewProcessor ?? new DonationPhotoOverviewProcessor();
  const heatmap = options?.heatmapProcessor ?? new HeatmapProcessor();
  const notifications =
    options?.notificationProcessor ??
    new NotificationProcessor(undefined, { realtimeService: realtime });

  return async (
    event: EventBridgeEvent<string, DomainEventDetail>,
    context?: Context,
  ): Promise<{ heatmap: unknown; notifications: unknown }> => {
    return runWithRequestContext(
      {
        awsRequestId: context?.awsRequestId,
        requestId: event.id,
        route: 'eventbridge:domain',
        method: 'EVENT',
      },
      async () => {
    const detail = event.detail;
    if (!detail || !detail.eventId || !detail.event) {
      logger.warn('Ignored malformed EventBridge event', { id: event.id });
      return {
        heatmap: { processed: false, reason: 'malformed' },
        notifications: { processed: false, reason: 'malformed' },
      };
    }

    const [heatmapResult, notificationResult] = await Promise.all([
      heatmap.process(detail),
      notifications.process(detail),
      photoOverview.process(detail),
    ]);

    return {
      heatmap: heatmapResult,
      notifications: notificationResult,
    };
      },
    );
  };
}

export const handler = createEventProcessorHandler();
