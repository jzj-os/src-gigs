import { createLocalNotifier } from './rl-notify';
import {
  MAINTENANCE_QUEUE,
  createBoss,
  createDb,
  createLogger,
  createPiLlmClient,
  createScoutAgent,
  destroyBoss,
  loadConfig,
  type Boss,
  type Db,
  type LlmClient,
  type ScoutAgentService,
} from '@os/core';
import { createFakeLlm } from '@os/core/testing';

import {
  createBrowserManager,
  createRlBrowserManager,
  registerBuiltinAdapters,
} from '@os/collectors';

import { startHeartbeat } from './heartbeat';
import { createAnalysisHandler } from './handlers/analysis';
import { createCollectionHandler } from './handlers/collection';
import { createMaintenanceHandler } from './handlers/maintenance';
import { createRlMonitorHandler } from './handlers/rl-monitor';
import { registerHandlers, type WorkerHandlers } from './handlers';
import { SOURCE_SYNC_INTERVAL_MS, startScheduleSync } from './sync-schedules';
import { WEBHOOK_DISPATCH_INTERVAL_MS, startWebhookDispatch } from './webhook-dispatch';

// 03-domain.md §7：maintenance 定时（Asia/Shanghai）。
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

// LLM_FAKE=true 时用 FakeLlm（E2E/本地演示），否则用 pi-ai 真实客户端
function createLlmClient(config: ReturnType<typeof loadConfig>): LlmClient {
  return config.llm.fake ? createFakeLlm({}) : createPiLlmClient(config.llm);
}

function defaultHandlers(
  db: Db,
  boss: Boss,
  log: ReturnType<typeof createLogger>,
  config: ReturnType<typeof loadConfig>,
): WorkerHandlers {
  // 06 §3：启动时注册真实平台 Adapter（幂等，覆盖式注册）
  registerBuiltinAdapters();
  const browserManager = createBrowserManager({ profileDir: config.browserProfileDir });
  const llm = createLlmClient(config);
  const agent: ScoutAgentService = createScoutAgent({
    llm,
    maxOutputTokens: config.llm.maxOutputTokens,
  });
  return {
    collection: createCollectionHandler({ db, boss, log, browserManager }),
    analysis: createAnalysisHandler({
      db,
      log,
      agent,
      modelId: llm.modelId,
      dailyBudgetUsd: config.llm.dailyBudgetUsd,
    }),
    maintenance: createMaintenanceHandler({ db, log, rawRetentionDays: config.rawRetentionDays }),
    // 10-rl-monitor.md：RL 专家平台监测。调度默认关闭（有账号开启后才注册轮询）
    rlMonitor: createRlMonitorHandler({
      db,
      log,
      browser: createRlBrowserManager({ profileDir: config.browserProfileDir }),
      now: () => new Date(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      snapshotPath: config.rlMonitorSnapshot,
      notify: createLocalNotifier({ log, enabled: config.rlMonitorNotify }),
    }),
  };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const log = createLogger('worker', { level: config.logLevel });
  const db = createDb(config.databaseUrl);
  const boss = await createBoss(config.databaseUrl);
  await registerHandlers(boss, defaultHandlers(db, boss, log, config));
  await registerSchedules(boss, 'Asia/Shanghai');
  const scheduleSync = startScheduleSync(boss, db, {
    intervalMs: SOURCE_SYNC_INTERVAL_MS,
    tz: 'Asia/Shanghai',
    log,
  });
  const webhookDispatch = startWebhookDispatch(db, {
    webhookUrl: config.webhook.url,
    secret: config.webhook.secret,
    events: config.webhook.events,
    intervalMs: WEBHOOK_DISPATCH_INTERVAL_MS,
    log,
  });
  const heartbeat = startHeartbeat(db);
  log.info('worker started');

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('worker stopping');
    scheduleSync.stop();
    webhookDispatch.stop();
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
