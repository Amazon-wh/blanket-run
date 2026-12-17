
import app from './app.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';

const server = app.listen(port, host, () => {
  console.info(`Blanket Run API listening on http://${host}:${port}`);
});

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
