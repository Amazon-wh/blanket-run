
import express, { type Express } from 'express';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'blanket-run-api',
      timestamp: new Date().toISOString(),
    });
  });

  return app;
}

const app = createApp();

export default app;
