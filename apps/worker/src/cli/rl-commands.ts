import type { Command } from 'commander';

import { AppError, type Db } from '@os/core';
import { QueryRlInputSchema, RL_SITE_LABELS } from '@os/shared';

import { addRlAccount, listRlAccounts, type RlAccountRow } from './rl-accounts';
import { exportRlSnapshot } from './rl-export';
import { RL_CHANNEL_LABEL, briefRlTime, readRlReport } from './rl-report';

// 10-rl-monitor.md：`pnpm cli rl:*` 命令装配（账号绑定、导出快照、阅读报告）。
// 逻辑在 rl-accounts / rl-export / rl-report；这里只做参数解析与输出。
// 依赖按需创建：不执行 rl 命令时不需要数据库配置。

export interface RlCliDeps {
  readonly db: Db;
  readonly snapshotPath: string;
  readonly now: () => Date;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly setExitCode: (code: number) => void;
}

type Action = (deps: RlCliDeps, args: readonly string[]) => Promise<void>;

const EXIT_FAILURE = 1;
const DEFAULT_ACCOUNT = 'main';

interface IssueLike {
  readonly path: readonly PropertyKey[];
}

function describeIssues(issues: readonly IssueLike[]): string {
  const paths = issues.map((issue) => issue.path.map(String).join('.'));
  return [...new Set(paths)].join(', ');
}

function describeAccount(row: RlAccountRow): string[] {
  const flags = [
    row.enabled ? '已启用' : '未启用',
    row.scheduleEnabled ? '调度开' : '调度关',
    ...(row.pausedReason === null ? [] : [`已暂停：${row.pausedReason}`]),
  ].join('  ');
  return [
    `${RL_SITE_LABELS[row.site]}（${row.site}）/${row.account}  ${flags}`,
    ...row.channels.map(
      (channel) =>
        `  ${RL_CHANNEL_LABEL[channel.channel]}  ${channel.status}/${channel.coverage}` +
        `  检查 ${briefRlTime(channel.lastAttemptAt)}` +
        `  成功 ${channel.lastSuccessAt === null ? '从未' : briefRlTime(channel.lastSuccessAt)}`,
    ),
  ];
}

async function accountAction(
  deps: RlCliDeps,
  [action, site, account]: readonly string[],
): Promise<void> {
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

export function registerRlCommands(program: Command, createDeps: () => RlCliDeps): void {
  // 可预期的输入问题（AppError）只报一句话并以失败码退出，不打印堆栈
  const guarded =
    (action: Action) =>
    async (...args: string[]): Promise<void> => {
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
}
