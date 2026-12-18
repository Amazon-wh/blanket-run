
import type { IncomingMessage } from 'node:http';
import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';
import serverless from 'serverless-http';
import app from './app.js';

export const handler = serverless(app, {
  request: (
    request: IncomingMessage,
    event: APIGatewayProxyEventV2,
    _context: Context,
  ) => {
    Object.assign(request, {
      apiGateway: { event },
    });
  },
});
