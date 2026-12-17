import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';
import serverlessHttp from 'serverless-http';
import { app } from './app';
import { getEnv } from './config/env';

// Validate configuration at Lambda cold start so misconfigured deployments fail fast.
getEnv();

const serverlessHandler = serverlessHttp(app, {
  request: (req: unknown, _event: unknown, context: unknown) => {
    const expressReq = req as { headers: Record<string, string | string[] | undefined> };
    const lambdaContext = context as Context | undefined;
    if (!expressReq.headers['x-request-id'] && lambdaContext?.awsRequestId) {
      expressReq.headers['x-request-id'] = lambdaContext.awsRequestId;
    }
  },
});

export const handler = async (
  event: APIGatewayProxyEventV2,
  context: Context,
): Promise<unknown> => {
  return serverlessHandler(event, context);
};
