import { app } from './app.ts';
import { assertLocalDynamoDbEndpoint } from './local/dynamodb-safety.ts';

assertLocalDynamoDbEndpoint(process.env.DYNAMODB_ENDPOINT);
const port = Number(process.env.PORT ?? 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new RangeError(`Invalid PORT "${process.env.PORT}".`);
}

const server = app.listen(port, () => {
  console.log(`Blanket Run API listening on http://localhost:${port}`);
});

server.on('error', (error) => {
  console.error('Local API server failed:', error);
  process.exitCode = 1;
});
