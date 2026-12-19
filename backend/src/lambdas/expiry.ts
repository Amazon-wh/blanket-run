import type { Context } from 'aws-lambda';
import { DispatchService } from '../modules/dispatch/dispatch.service';
import { logger } from '../utils/logger';
import { runWithRequestContext } from '../utils/requestContext';

const dispatch = new DispatchService();

export async function handler(_event?: unknown, context?: Context) {
  return runWithRequestContext(
    {
      awsRequestId: context?.awsRequestId,
      route: 'schedule:expiry',
      method: 'SCHEDULE',
    },
    async () => {
      const result = await dispatch.expireDue();
      logger.info('Processed due reservations', { result });
      return result;
    },
  );
}
