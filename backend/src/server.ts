import { createApp } from './app';
import { env } from './config/env';
import { assertSafeRuntime } from './config/demoRuntimeGuard';
import { ensureCatalogSeeded } from './integrations/train-provider/trainProvider';
import { startScheduledMonitoringLoop } from './services/monitoring/monitoringService';
import { logger } from './utils/logger';

async function main() {
  assertSafeRuntime();
  await ensureCatalogSeeded();
  const app = createApp();
  startScheduledMonitoringLoop();

  app.listen(env.port, '127.0.0.1', () => {
    logger.info(`Fog Mode backend listening on http://localhost:${env.port}`, {
      dynamoDbMode: env.dynamoDbMode,
      eventBusMode: env.eventBusMode,
      mlProviderMode: env.mlProviderMode,
    });
  });
}

main().catch((err) => {
  console.error('Failed to start Fog Mode backend:', err);
  process.exit(1);
});
