import 'dotenv/config';
import { app } from './app';
import { getEnv } from './config/env';
import { logger } from './utils/logger';

function startServer(): void {
  const env = getEnv();

  const server = app.listen(env.PORT, () => {
    logger.info('Blanket Run backend server started', {
      port: env.PORT,
      environment: env.NODE_ENV,
      awsRegion: env.AWS_REGION,
      dynamoTable: env.DYNAMODB_TABLE,
    });
  });

  const shutdown = (signal: string): void => {
    logger.info('Shutdown signal received, closing HTTP server', { signal });
    server.close((err) => {
      if (err) {
        logger.error('Error while closing HTTP server', {
          error: err.message,
        });
        process.exit(1);
      }
      logger.info('HTTP server closed cleanly');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer();
