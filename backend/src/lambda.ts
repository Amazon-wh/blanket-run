import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';
import serverlessHttp from 'serverless-http';
import { app } from './app';
import { getEnv } from './config/env';
import { runWithRequestContext } from './utils/requestContext';

// Validate configuration at Lambda cold start so misconfigured deployments fail fast.
getEnv();

const serverlessHandler = serverlessHttp(app, {
  request: (req: unknown, event: unknown, context: unknown) => {
    const expressReq = req as { headers: Record<string, string | string[] | undefined> };
    const lambdaContext = context as Context | undefined;
    const apiEvent = event as APIGatewayProxyEventV2 | undefined;

    if (lambdaContext?.awsRequestId && !expressReq.headers['x-aws-request-id']) {
      expressReq.headers['x-aws-request-id'] = lambdaContext.awsRequestId;
    }

    const apiGatewayRequestId = apiEvent?.requestContext?.requestId;
    if (!expressReq.headers['x-request-id']) {
      expressReq.headers['x-request-id'] =
        apiGatewayRequestId ?? lambdaContext?.awsRequestId;
    }
  },
});

export const handler = async (
  event: APIGatewayProxyEventV2,
  context: Context,
): Promise<unknown> => {
  return runWithRequestContext(
    {
      awsRequestId: context?.awsRequestId,
      requestId: event?.requestContext?.requestId ?? context?.awsRequestId,
      route: event?.rawPath,
      method: event?.requestContext?.http?.method,
    },
    () => serverlessHandler(event, context),
  );
};
