import 'dotenv/config';
import { getEnv } from '../config/env';
import { verifyDynamoDbAccess } from '../config/readiness';
import { assertLocalDynamoDbEndpoint } from './dynamodb-safety';

async function main(): Promise<void> {
  assertLocalDynamoDbEndpoint(process.env.DYNAMODB_ENDPOINT);
  await verifyDynamoDbAccess();
  console.log(`DynamoDB table ${getEnv().DYNAMODB_TABLE} and GSI1-GSI3 are readable.`);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
