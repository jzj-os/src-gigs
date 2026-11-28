import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createManualOpportunity } from '@os/core';
import {
  clearQueue,
  clearTables,
  createDb,
  seedSettings,
  TEST_DATABASE_URL,
} from '@os/core/testing';
import { SourceConfigSchema } from '@os/shared';
import type { Db } from '@os/core';

// E2E 全局准备：清空测试库 → 种子（偏好 + 来源）→ 构造一条测试商机，
// 再以 LLM_FAKE=true 启动 worker（webServer 的 url 探活无法区分 server
// 与 worker，同端口会跳过启动，因此 worker 在这里手动拉起）。
let workerProcess: ReturnType<typeof spawn> | null = null;

export default async function globalSetup(): Promise<() => Promise<void>> {
  const db = createDb(TEST_DATABASE_URL);
  try {
    await clearQueue(db);
    await clearTables(db);
    await seedE2eData(db);
  } finally {
    await db.$disconnect();
  }

  const e2eDir = dirname(fileURLToPath(import.meta.url));
  try {
    workerProcess = spawn('pnpm', ['--filter', '@os/worker', 'exec', 'tsx', 'src/main.ts'], {
      cwd: e2eDir,
      env: {
        ...process.env,
        DATABASE_URL: TEST_DATABASE_URL,
        LLM_FAKE: 'true',
        ADMIN_PASSWORD: 'e2e-admin-password',
        COOKIE_SECRET: 'c'.repeat(32),
        LOG_LEVEL: 'warn',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true, // 独立进程组，teardown 可整组杀死（pnpm→tsx→node 链路）
    });
    workerProcess.stdout?.on('data', (chunk: Buffer) => process.stdout.write(`[worker] ${chunk}`));
    workerProcess.stderr?.on('data', (chunk: Buffer) =>
      process.stdout.write(`[worker:err] ${chunk}`),
    );
    workerProcess.on('error', (error) => {
      process.stdout.write(`[worker] spawn error: ${error.message}\n`);
    });

    await waitForWorker(db);
  } catch (error) {
    await stopWorkerProcess();
    throw error;
  }

  return async () => {
    await stopWorkerProcess();
  };
}

// 杀掉整个进程组（detached spawn），SIGTERM 后等退出，5 秒兜底 SIGKILL
async function stopWorkerProcess(): Promise<void> {
  const proc = workerProcess;
  workerProcess = null;
  if (proc === null || proc.exitCode !== null) return;
  if (proc.pid !== undefined) {
    try {
      process.kill(-proc.pid, 'SIGTERM');
    } catch {
      // 进程组可能已退出
    }
  }
  const exited = new Promise<void>((resolve) => proc.once('exit', () => resolve()));
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 5_000));
  await Promise.race([exited, timeout]);
  if (proc.exitCode === null && proc.pid !== undefined) {
    try {
      process.kill(-proc.pid, 'SIGKILL');
    } catch {
      // 已退出
    }
  }
  await Promise.race([exited, timeout]);
}

const WORKER_READY_TIMEOUT_MS = 30_000;

async function waitForWorker(db: Db): Promise<void> {
  const deadline = Date.now() + WORKER_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const heartbeat = await db.workerHeartbeat.findUnique({ where: { id: 'worker' } });
    if (heartbeat !== null) return;
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 500));
  }
  throw new Error('worker did not write heartbeat within 30s');
}

export async function seedE2eData(db: Db): Promise<void> {
  await db.source.create({
    data: {
      code: 'manual',
      name: '手动录入',
      enabled: true,
      sessionStatus: 'logged_in',
      config: SourceConfigSchema.parse({}),
    },
  });
  await db.source.create({
    data: {
      code: 'programmer_inn',
      name: '程序员客栈',
      enabled: true,
      sessionStatus: 'unknown',
      config: SourceConfigSchema.parse({}),
    },
  });
  await db.source.create({
    data: {
      code: 'zbj',
      name: '猪八戒网',
      enabled: true,
      sessionStatus: 'unknown',
      config: SourceConfigSchema.parse({}),
    },
  });
  await seedSettings(db);

  const ctx = { db, boss: null, actor: 'user' as const, now: () => new Date() };
  await createManualOpportunity(
    ctx,
    {
      externalId: null,
      sourceUrl: null,
      title: 'E2E 种子：开发一个内部报表系统',
      description:
        '需要一个内部报表系统，包含数据导入、报表配置和导出功能。' +
        '预算 8000 元，工期 30 天，需要支持多角色权限。',
      detailText: null,
      budgetMinCents: 600000,
      budgetMaxCents: 1000000,
      budgetText: '6千-1万',
      durationDays: 30,
      publishedAt: null,
      deadlineAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      tags: ['报表'],
      sourceClosed: false,
    },
    { analyze: false },
  );
}
