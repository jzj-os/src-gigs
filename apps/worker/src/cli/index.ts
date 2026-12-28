import { createLocalNotifier } from '../rl-notify';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

import { Command } from 'commander';
import { createBoss, createDb, createLogger, destroyBoss, loadConfig } from '@os/core';
import {
  createBrowserManager,
  createRlBrowserManager,
  getRlSiteAdapter,
  registerBuiltinAdapters,
} from '@os/collectors';

import { runSourceLogin } from './source-login';
import { runSourceCapture } from './source-capture';
import { registerRlCommands } from './rl-commands';
import { loadEnvFile } from './load-env';
import { createCollectionHandler } from '../handlers/collection';

// 06-collector.md §7：CLI 面向用户的输出用 console.log（AGENTS.md §4 允许）。
// CLI 不读取、不打印 Cookie；账号密码只在浏览器页面里输入。

const program = new Command();
program.name('cli').description('Order Scout 采集 CLI');

// README 约定「填好 .env 后直接 pnpm cli …」：加载仓库根目录的 .env。
// 已在环境里设置的变量优先；没有 .env 时照旧只读环境变量。
loadEnvFile(fileURLToPath(new URL('../../../../.env', import.meta.url)));

// 06 §3：CLI 与 worker 共用 Adapter 注册表，入口处注册（幂等）
registerBuiltinAdapters();

async function waitForEnter(prompt: string): Promise<void> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  await rl.question(prompt);
  rl.close();
}

async function withCleanup<T>(fn: () => Promise<T>): Promise<T> {
  const config = loadConfig();
  const db = createDb(config.databaseUrl);
  try {
    return await fn();
  } finally {
    await db.$disconnect();
  }
}

program
  .command('source:login <code>')
  .description('headed 打开来源登录页，完成登录后回终端按回车检查')
  .action(async (code: string) => {
    await withCleanup(async () => {
      const config = loadConfig();
      const db = createDb(config.databaseUrl);
      const manager = createBrowserManager({ profileDir: config.browserProfileDir });
      const outcome = await runSourceLogin({ db, manager }, code, {
        waitForConfirm: () => waitForEnter('在浏览器中完成登录后，回到这里按回车检查登录状态...'),
      });
      if (outcome === 'logged_in') {
        console.log(`登录成功：来源 ${code} 已恢复采集`);
      } else {
        console.log(`未检测到登录状态：请重试 pnpm cli source:login ${code}`);
        process.exitCode = 1;
      }
    });
  });

program
  .command('source:capture <code> <url>')
  .description('headed 打开页面，确认加载完整后按回车，保存脱敏 HTML 到 fixtures/')
  .action(async (code: string, url: string) => {
    await withCleanup(async () => {
      const config = loadConfig();
      const manager = createBrowserManager({ profileDir: config.browserProfileDir });
      const filePath = await runSourceCapture({ manager, outputDir: 'fixtures' }, code, url, {
        waitForConfirm: () => waitForEnter('确认页面加载完整后按回车保存...'),
      });
      console.log(`已保存：${filePath}`);
    });
  });

program
  .command('source:collect <code>')
  .description('前台执行一次采集并打印统计（不经过队列）')
  .action(async (code: string) => {
    const config = loadConfig();
    const log = createLogger('cli', { level: config.logLevel });
    const db = createDb(config.databaseUrl);
    const boss = await createBoss(config.databaseUrl);
    const manager = createBrowserManager({ profileDir: config.browserProfileDir });
    try {
      const handle = createCollectionHandler({ db, boss, log, browserManager: manager });
      await handle({ sourceCode: code, trigger: 'cli' });
      const source = await db.source.findUniqueOrThrow({ where: { code } });
      const task = await db.collectionTask.findFirstOrThrow({
        where: { sourceId: source.id },
        orderBy: { startedAt: 'desc' },
      });
      console.log(
        `采集完成：${task.status}，发现 ${task.itemsFound}，新建 ${task.itemsCreated}，` +
          `更新 ${task.itemsUpdated}，跳过 ${task.itemsSkipped}，失败 ${task.detailFailed}，` +
          `访问页面 ${task.pagesVisited}`,
      );
    } finally {
      await destroyBoss(boss);
      await db.$disconnect();
    }
  });

// 10-rl-monitor.md：RL 监测命令（账号绑定、导出快照、阅读报告）。
// 依赖按需创建：不执行 rl 命令时不需要数据库连接。
let rlDb: ReturnType<typeof createDb> | null = null;
registerRlCommands(program, () => {
  const config = loadConfig();
  rlDb ??= createDb(config.databaseUrl);
  return {
    db: rlDb,
    snapshotPath: config.rlMonitorSnapshot,
    notify: createLocalNotifier({
      log: createLogger('rl-monitor', { level: config.logLevel }),
      enabled: config.rlMonitorNotify,
    }),
    now: () => new Date(),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
    setExitCode: (code) => {
      process.exitCode = code;
    },
    createBrowser: () => createRlBrowserManager({ profileDir: config.browserProfileDir }),
    getAdapter: getRlSiteAdapter,
    waitForConfirm: () => waitForEnter('在浏览器窗口里完成登录后，回到这里按回车检查登录状态...'),
  };
});

program
  .parseAsync(process.argv)
  .then(async () => {
    await rlDb?.$disconnect();
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
