import { createBoss, createDb, destroyBoss, loadConfig } from '@os/core';
import { createLogger } from '@os/core';

import { buildApp } from './app';

// 01-architecture.md §1：server 默认监听 127.0.0.1，托管 apps/web/dist；
// 容器部署用 SERVER_HOST=0.0.0.0 覆盖。
async function main(): Promise<void> {
  const config = loadConfig();
  const log = createLogger('server', { level: config.logLevel });
  const db = createDb(config.databaseUrl);
  const boss = await createBoss(config.databaseUrl);
  const app = await buildApp({ db, config, boss });

  await app.listen({ port: config.serverPort, host: config.serverHost });
  log.info({ port: config.serverPort, host: config.serverHost }, 'server started');

  const shutdown = async (): Promise<void> => {
    await app.close();
    await destroyBoss(boss);
    await db.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
