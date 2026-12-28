import type { Command } from 'commander';

import { AppError, createLogger, type Db } from '@os/core';
import type { RlBrowserManager, RlSiteAdapter } from '@os/collectors';
import { QueryRlInputSchema, RL_SITE_LABELS } from '@os/shared';

import { addRlAccount, describeAccount, listRlAccounts } from './rl-accounts';
import { exportRlSnapshot } from './rl-export';
import { readRlReport } from './rl-report';
import { runRlCheckNow, runRlLogin, setRlSchedule, type RlLoginOptions } from './rl-ops';

// 10-rl-monitor.md：`pnpm cli rl:*` 命令装配（账号绑定、导出快照、阅读报告、检查、调度、登录）。
// 逻辑在 rl-accounts / rl-export / rl-report / rl-ops；这里只做参数解析与输出。
// 依赖按需创建：不执行 rl 命令时不需要数据库配置。

export interface RlCliDeps {
  readonly db: Db;
  readonly snapshotPath: string;
  readonly now: () => Date;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly setExitCode: (code: number) => void;
  /** rl:check 与 rl:login 需要；未提供时这两个命令给出明确提示 */
  readonly createBrowser?: () => RlBrowserManager;
  readonly getAdapter?: (site: string) => RlSiteAdapter | null;
  /** 等用户确认已登录（CLI 传入 readline；测试传 no-op） */
  readonly waitForConfirm?: () => Promise<void>;
  /** 登录流程（默认真实实现；测试注入） */
  readonly runLogin?: typeof runRlLogin;
}

type Action = (deps: RlCliDeps, args: readonly string[]) => Promise<void>;

const EXIT_FAILURE = 1;
const DEFAULT_ACCOUNT = 'main';
// rl:login --wait 不带秒数时的等待时限
const DEFAULT_LOGIN_WAIT_SECONDS = 600;
const MAX_LOGIN_WAIT_SECONDS = 30 * 60;
// 只用于 handler 的结构化日志；面向用户的输出一律走 deps.out
const QUIET_LOGGER = createLogger('cli', { level: 'silent' });

interface IssueLike {
  readonly path: readonly PropertyKey[];
}

function describeIssues(issues: readonly IssueLike[]): string {
  const paths = issues.map((issue) => issue.path.map(String).join('.'));
  return [...new Set(paths)].join(', ');
}

interface BrowserDeps {
  readonly browser: RlBrowserManager;
  readonly getAdapter: (site: string) => RlSiteAdapter | null;
}

// 浏览器相关的命令必须有浏览器与适配器来源：缺了就明确提示，不静默退化
function browserDeps(deps: RlCliDeps): BrowserDeps {
  if (deps.createBrowser === undefined || deps.getAdapter === undefined) {
    throw new AppError('VALIDATION_ERROR', '该命令需要浏览器：请在 src-gigs 仓库目录下通过 pnpm cli 执行');
  }
  return { browser: deps.createBrowser(), getAdapter: deps.getAdapter };
}

async function accountAction(deps: RlCliDeps, [action, site, account]: readonly string[]): Promise<void> {
  if (action === 'list') {
    const rows = await listRlAccounts(deps.db);
    if (rows.length === 0) {
      deps.out('尚未绑定任何账号。新增：pnpm cli rl:account add <site> [account]');
    }
    for (const row of rows) {
      for (const line of describeAccount(row)) deps.out(line);
    }
    return;
  }
  if (action !== 'add') {
    throw new AppError('VALIDATION_ERROR', `未知操作：${action}，可用：add、list`);
  }
  if (site === undefined) {
    throw new AppError('VALIDATION_ERROR', '用法：pnpm cli rl:account add <site> [account]');
  }
  const added = await addRlAccount(deps.db, { site, account: account ?? DEFAULT_ACCOUNT });
  const label = `${RL_SITE_LABELS[added.site]}（${added.site}）/${added.account}`;
  deps.out(
    added.created
      ? `已绑定账号：${label}，已启用，调度默认关闭`
      : `账号已存在：${label}（未改动任何设置）`,
  );
}

async function exportAction(deps: RlCliDeps): Promise<void> {
  const outcome = await exportRlSnapshot(deps.db, {
    now: deps.now(),
    filePath: deps.snapshotPath,
  });
  deps.out(
    outcome === 'written' ? `快照已导出：${deps.snapshotPath}` : '未导出：已有快照比本次结果更新',
  );
}

async function reportAction(deps: RlCliDeps, [view, site]: readonly string[]): Promise<void> {
  const input = QueryRlInputSchema.safeParse({ view, site });
  if (!input.success) {
    throw new AppError('VALIDATION_ERROR', `参数不合法：${describeIssues(input.error.issues)}`);
  }
  const report = await readRlReport(deps.snapshotPath, input.data, deps.now());
  for (const line of report.split('\n')) deps.out(line);
}

// 手动检查：前台跑一轮并打印各账号栏目的状态（不受检查时段与间隔限制）
async function checkAction(deps: RlCliDeps, [site, account]: readonly string[]): Promise<void> {
  const { browser, getAdapter } = browserDeps(deps);
  const lines = await runRlCheckNow(
    { ...deps, log: QUIET_LOGGER, browser, getAdapter },
    { site, account },
  );
  if (lines.length === 0) {
    deps.out('没有匹配的已绑定账号。新增：pnpm cli rl:account add <site> [account]');
    return;
  }
  for (const line of lines) deps.out(line);
  deps.out('提示：标注「待现场核对」的站点尚未真正采集，见 pnpm cli rl:login <site>');
}

async function scheduleAction(deps: RlCliDeps, [site, flag]: readonly string[]): Promise<void> {
  if (flag !== 'on' && flag !== 'off') {
    throw new AppError('VALIDATION_ERROR', '用法：pnpm cli rl:schedule <site> <on|off>');
  }
  deps.out(await setRlSchedule(deps.db, site ?? '', flag === 'on'));
}

interface LoginCliOptions {
  readonly wait?: string | true;
}

// --wait [秒]：不等回车，等页面自己离开登录页
function loginWaitOf(wait: string | true | undefined): RlLoginOptions {
  if (wait === undefined) return {};
  if (wait === true) return { waitForLogin: { timeoutMs: DEFAULT_LOGIN_WAIT_SECONDS * 1000 } };
  const seconds = Number.parseInt(wait, 10);
  if (!/^\d+$/.test(wait) || seconds < 1 || seconds > MAX_LOGIN_WAIT_SECONDS) {
    throw new AppError(
      'VALIDATION_ERROR',
      `--wait 的秒数须是 1–${MAX_LOGIN_WAIT_SECONDS} 的整数`,
    );
  }
  return { waitForLogin: { timeoutMs: seconds * 1000 } };
}

// 本人登录：headed 打开该账号专属的浏览器窗口；完成后回终端按回车，或用 --wait 等页面自动离开登录页
async function loginAction(
  deps: RlCliDeps,
  [site, account]: readonly string[],
  options: LoginCliOptions,
): Promise<void> {
  if (site === '') {
    throw new AppError('VALIDATION_ERROR', '用法：pnpm cli rl:login <site> [account] [--wait [秒]]');
  }
  // 先校验参数，再准备浏览器
  const wait = loginWaitOf(options.wait);
  const { browser, getAdapter } = browserDeps(deps);
  const result = await (deps.runLogin ?? runRlLogin)(
    { ...deps, log: QUIET_LOGGER, browser, getAdapter },
    site ?? '',
    account === '' ? DEFAULT_ACCOUNT : account,
    wait,
  );
  for (const line of result.lines) deps.out(line);
  if (result.outcome === 'logged_out') deps.setExitCode(EXIT_FAILURE);
}

export function registerRlCommands(program: Command, createDeps: () => RlCliDeps): void {
  // 可预期的输入问题（AppError）只报一句话并以失败码退出，不打印堆栈
  const guarded = (action: Action) => async (...args: string[]): Promise<void> => {
    const deps = createDeps();
    try {
      await action(deps, args);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      deps.err(error.message);
      deps.setExitCode(EXIT_FAILURE);
    }
  };

  program
    .command('rl:account <action> [site] [account]')
    .description('RL 账号绑定：add <site> [account=main]（默认启用、调度关闭）｜list')
    .action(guarded(accountAction));

  program
    .command('rl:export')
    .description('从数据库导出 RL 监测快照（原子替换 RL_MONITOR_SNAPSHOT）')
    .action(guarded(exportAction));

  program
    .command('rl:report [view] [site]')
    .description('读取 RL 监测快照并打印报告（view: overview|projects|notices|changes|health）')
    .action(guarded(reportAction));

  program
    .command('rl:check [site] [account]')
    .description('立即检查一轮并打印各账号栏目的状态（可只查某个站点或账号）')
    .action(guarded(checkAction));

  program
    .command('rl:schedule <site> <on|off>')
    .description('按站点开启或关闭定时检查（默认关闭）')
    .action(guarded(scheduleAction));

  // 带选项的命令：处理函数显式声明第三个参数，commander 才会把选项传进来
  const guardedWithOptions =
    (action: (deps: RlCliDeps, args: readonly string[], options: LoginCliOptions) => Promise<void>) =>
    async (first: string | undefined, second: string | undefined, options: LoginCliOptions): Promise<void> => {
      const deps = createDeps();
      try {
        await action(deps, [first ?? '', second ?? ''], options);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        deps.err(error.message);
        deps.setExitCode(EXIT_FAILURE);
      }
    };

  program
    .command('rl:login <site> [account]')
    .description('headed 打开该账号的专属浏览器窗口；完成登录后回终端按回车，或加 --wait 等页面自动离开登录页')
    .option('--wait [秒]', '不等回车，等页面自己离开登录页；默认 600 秒')
    .action(guardedWithOptions(loginAction));
}
