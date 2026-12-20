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

  const host =
    process.env.DEMO_CLOUD_MODE === 'true'
      ? '0.0.0.0'
      : '127.0.0.1';

  app.listen(env.port, host, () => {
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
