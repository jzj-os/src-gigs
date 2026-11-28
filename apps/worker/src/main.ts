import { MAINTENANCE_QUEUE, createBoss, createDb, destroyBoss, loadConfig } from '@os/core';
import type { Boss, Db } from '@os/core';
import { createLogger } from '@os/core';

import { createBrowserManager } from '@os/collectors';

import { startHeartbeat } from './heartbeat';
import { createCollectionHandler } from './handlers/collection';
import { registerHandlers, type WorkerHandlers } from './handlers';

// 03-domain.md §7：maintenance 定时（Asia/Shanghai）。来源 cron 同步在 T-19 加入。
const MAINTENANCE_SCHEDULES = [
  { cron: '0 * * * *', payload: { task: 'hourly' as const }, name: 'maintenance-hourly' },
  { cron: '30 3 * * *', payload: { task: 'daily' as const }, name: 'maintenance-daily' },
] as const;

async function registerSchedules(boss: Boss, tz: string): Promise<void> {
  for (const schedule of MAINTENANCE_SCHEDULES) {
    await boss.schedule(MAINTENANCE_QUEUE, schedule.cron, schedule.payload, {
      tz,
      singletonKey: `maintenance:${schedule.payload.task}`,
    });
  }
}

function defaultHandlers(
  db: Db,
  boss: Boss,
  log: ReturnType<typeof createLogger>,
  browserProfileDir: string,
): WorkerHandlers {
  // T-12：采集 handler（06 §4）。browserManager 在 worker 生命周期内复用。
  const browserManager = createBrowserManager({ profileDir: browserProfileDir });
  return {
    collection: createCollectionHandler({ db, boss, log, browserManager }),
    analysis: async (payload) => {
      log.info({ opportunityId: payload.opportunityId }, 'analysis handler: TODO(T-11)');
    },
    maintenance: async (payload) => {
      log.info({ task: payload.task }, 'maintenance handler: TODO(T-11)');
    },
  };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const log = createLogger('worker', { level: config.logLevel });
  const db = createDb(config.databaseUrl);
  const boss = await createBoss(config.databaseUrl);
  await registerHandlers(boss, defaultHandlers(db, boss, log, config.browserProfileDir));
  await registerSchedules(boss, 'Asia/Shanghai');
  const heartbeat = startHeartbeat(db);
  log.info('worker started');

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('worker stopping');
    heartbeat.stop();
    await destroyBoss(boss); // graceful，最多等 SHUTDOWN_TIMEOUT_SECONDS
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
