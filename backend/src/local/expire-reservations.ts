import 'dotenv/config';
import { DispatchService } from '../modules/dispatch/dispatch.service';
import { assertLocalDynamoDbEndpoint } from './dynamodb-safety';

async function main() {
  assertLocalDynamoDbEndpoint(process.env.DYNAMODB_ENDPOINT);
  const result = await new DispatchService().expireDue();
  console.info('Processed due reservations', result);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
