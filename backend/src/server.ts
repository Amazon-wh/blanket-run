
import app from './app.js';
import { assertLocalDynamoDbEndpoint } from './local/dynamodb-safety.js';

const host = process.env.HOST ?? '0.0.0.0';
const port = Number(process.env.PORT ?? 3000);

// Validate local DynamoDB endpoint before starting the server.
assertLocalDynamoDbEndpoint(process.env.DYNAMODB_ENDPOINT);

// Validate port configuration.
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new RangeError(`Invalid PORT "${process.env.PORT}".`);
}

const server = app.listen(port, host, () => {
  console.info(`Blanket Run API listening on http://${host}:${port}`);
});

// Handle server errors.
server.on('error', (error) => {
  console.error('Local API server failed:', error);
  process.exitCode = 1;
});

// Graceful shutdown.
function shutdown(signal: NodeJS.Signals): void {
  console.info(`Received ${signal}. Closing HTTP server.`);

  server.close((error) => {
    if (error) {
      console.error('Error while closing HTTP server:', error);
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
