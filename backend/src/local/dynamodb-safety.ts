export const LOCAL_DYNAMODB_ENDPOINT = 'http://localhost:8000';

export function assertLocalDynamoDbEndpoint(
  endpoint: string | undefined,
): asserts endpoint is typeof LOCAL_DYNAMODB_ENDPOINT {
  if (endpoint !== LOCAL_DYNAMODB_ENDPOINT) {
    throw new Error(
      `Local DynamoDB commands require DYNAMODB_ENDPOINT=${LOCAL_DYNAMODB_ENDPOINT}.`,
    );
  }
}
