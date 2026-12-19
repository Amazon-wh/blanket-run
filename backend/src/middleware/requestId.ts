import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '../utils/logger';
import { runWithRequestContext } from '../utils/requestContext';

const REQUEST_ID_HEADER = 'x-request-id';
const AWS_REQUEST_ID_HEADER = 'x-aws-request-id';

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header(REQUEST_ID_HEADER);
  const requestId =
    incoming && incoming.trim().length > 0 && incoming.length <= 128
      ? incoming.trim()
      : randomUUID();

  const awsIncoming = req.header(AWS_REQUEST_ID_HEADER);
  const awsRequestId =
    awsIncoming && awsIncoming.trim().length > 0 && awsIncoming.length <= 128
      ? awsIncoming.trim()
      : undefined;

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = Date.now();
  const route = req.path;
  const method = req.method;

  runWithRequestContext(
    {
      requestId,
      ...(awsRequestId ? { awsRequestId } : {}),
      route,
      method,
    },
    () => {
      res.on('finish', () => {
        logger.info('Request processed', {
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
        });
      });
      next();
    },
  );
}
