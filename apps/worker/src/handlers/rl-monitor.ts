import { loginReminderText } from '../rl-notify';
import { randomUUID } from 'node:crypto';

import {
  AppError,
  buildRlSnapshot,
  ingestRlBatch,
  writeRlSnapshot,
  type Db,
  type RlMonitorPayload,
} from '@os/core';
import {
  BROWSER_UNAVAILABLE,
  getRlSiteAdapter,
  runRlCheck,
  SOURCE_IN_USE,
  type RlBrowserManager,
  type RlSiteAdapter,
} from '@os/collectors';
import {
  RL_SITE_BROWSERS,
  RlBatchSchema,
  shanghaiIso,
  type RlBatch,
  type RlChannelName,
  type RlCheckStatus,
} from '@os/shared';

import type { createLogger } from '@os/core';

import { backoffUntil, selectRlAccounts, type RlPlanAccount } from './rl-monitor-plan';

// 10-rl-monitor.md「本机汇总」「每轮流程」：pg-boss 的 RL 监测 handler。
// 逐个账号（串行）检查 → 每个栏目的批次交给 ingestRlBatch（通知与项目各自提交）→
// 一轮结束从数据库导出快照。遇验证码或风控（blocked）立即停该账号并退避一小时，其他账号继续。
// 数据库不可用时导出失败，上一次成功的快照保持不变。

// 限流或风控后无明确提示时的退避时长
export const RL_BACKOFF_HOURS = 1;
const SCOPE = 'all-v1';
const CHANNELS: readonly RlChannelName[] = ['notices', 'projects'];
// 契约对 detail 的长度上限
const MAX_DETAIL_LENGTH = 300;
const ADAPTER_PENDING_DETAIL = '站点适配器待现场核对，未采集';

/** rl_accounts 的一行（含决策与启动浏览器需要的字段） */
export interface RlManagedAccount extends RlPlanAccount {
  readonly headed: boolean;
  readonly identityDigest: string | null;
}

export interface RlMonitorDeps {
  readonly db: Db;
  readonly log: ReturnType<typeof createLogger>;
  readonly browser: RlBrowserManager;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  /** 导出的快照文件（config.rlMonitorSnapshot） */
  readonly snapshotPath: string;
  /** 临时网络错误后的重试延迟；默认 60 秒，测试注入 */
  readonly retryDelayMs?: number;
  /** 按站点取适配器；默认用正式注册表，测试注入模拟站点的适配器 */
  readonly getAdapter?: (site: string) => RlSiteAdapter | null;
  /** 账号退回登录页时的本机提醒（系统通知）；不给则只落待提醒记录 */
  readonly notify?: (text: string) => Promise<void>;
}

export type RlMonitorHandler = (payload: RlMonitorPayload) => Promise<void>;

export function createRlMonitorHandler(deps: RlMonitorDeps): RlMonitorHandler {
  return async (payload) => {
    const accounts: RlManagedAccount[] = await deps.db.rlAccount.findMany({
      include: { channelStates: { select: { lastAttemptAt: true } } },
    });
    const selection = selectRlAccounts(accounts, {
      trigger: payload.trigger,
      now: deps.now(),
      site: payload.site,
      account: payload.account,
    });
    for (const account of selection.due) {
      await checkAccount(deps, account);
    }
    if (selection.due.length > 0) {
      await writeRlSnapshot(deps.snapshotPath, await buildRlSnapshot(deps.db, { now: deps.now() }));
    }
    deps.log.info(
      {
        trigger: payload.trigger,
        checked: selection.due.length,
        skipped: selection.skipped.map(
          (entry) => `${entry.account.site}/${entry.account.account}: ${entry.reason}`,
        ),
      },
      'rl-monitor 一轮完成',
    );
  };
}

async function checkAccount(deps: RlMonitorDeps, account: RlManagedAccount): Promise<void> {
  const adapter = (deps.getAdapter ?? getRlSiteAdapter)(account.site);
  if (adapter === null) {
    // 尚未现场核对的站点：如实记录「待验」，不启动浏览器
    await recordBatches(
      deps,
      account,
      pendingBatches(account, deps.now(), 'layout_changed', ADAPTER_PENDING_DETAIL),
    );
    return;
  }
  const runId = randomUUID();
  try {
    const result = await deps.browser.withAccount(
      adapter,
      account.account,
      { browser: RL_SITE_BROWSERS[adapter.site], headed: account.headed },
      (ctx) =>
        runRlCheck(ctx, {
          adapter,
          account: account.account,
          runId,
          now: deps.now,
          boundIdentity: account.identityDigest,
          sleep: deps.sleep,
          retryDelayMs: deps.retryDelayMs,
        }),
    );
    const outcome = await recordBatches(deps, account, result.channels);
    if (outcome.blocked) {
      await startBackoff(deps, account.id);
    }
    // 刚退回登录页（本次新建了待登录提醒）：弹一次本机提醒
    if (outcome.loginReminded) await notifyLogin(deps, account);
  } catch (error) {
    await recordLaunchFailure(deps, account, runId, error);
  }
}

// 批次逐个入库；返回是否有栏目被拦截 / 风控（需要退避）
async function recordBatches(
  deps: RlMonitorDeps,
  account: RlManagedAccount,
  batches: readonly RlBatch[],
): Promise<{ blocked: boolean; loginReminded: boolean }> {
  let blocked = false;
  let loginReminded = false;
  for (const batch of batches) {
    const result = await ingestRlBatch(deps.db, batch);
    if (batch.status === 'blocked') blocked = true;
    // 提醒只在「新建」时有：账号仍处于登录暂停期间不会重复
    if (batch.status === 'login_required' && result.remindersCreated > 0) loginReminded = true;
    deps.log.info(
      {
        site: account.site,
        account: account.account,
        channel: batch.channel,
        status: batch.status,
        outcome: result.outcome,
        events: result.eventsCreated,
        reminders: result.remindersCreated,
      },
      'rl-monitor 栏目完成',
    );
  }
  return { blocked, loginReminded };
}

// 提醒发不出去只是少一次本机通知：待提醒记录已经入库，不影响这一轮的结论
async function notifyLogin(deps: RlMonitorDeps, account: RlManagedAccount): Promise<void> {
  if (deps.notify === undefined) return;
  try {
    await deps.notify(loginReminderText(account.site, account.account));
  } catch (error) {
    deps.log.warn({ err: error, site: account.site, account: account.account }, 'RL 登录提醒没有发出');
  }
}

function pendingBatches(
  account: RlManagedAccount,
  now: Date,
  status: RlCheckStatus,
  detail: string,
): RlBatch[] {
  const base = {
    site: account.site,
    account: account.account,
    scope: SCOPE,
    checkedAt: shanghaiIso(now),
    status,
    coverage: 'none',
    pages: 0,
    items: [],
    detail: detail.slice(0, MAX_DETAIL_LENGTH),
  };
  return CHANNELS.map((channel) => RlBatchSchema.parse({ ...base, runId: randomUUID(), channel }));
}

// 浏览器打不开（如要求 Edge 而 Edge 不可用）：记 blocked 并退避，绝不换另一个浏览器代查。
// 该账号正在被检查（并发触发互斥）不是故障：不记录、不退避。其余异常原样抛出，本轮失败。
async function recordLaunchFailure(
  deps: RlMonitorDeps,
  account: RlManagedAccount,
  runId: string,
  error: unknown,
): Promise<void> {
  if (!(error instanceof AppError)) throw error;
  if (error.code === SOURCE_IN_USE) {
    deps.log.info(
      { site: account.site, account: account.account },
      'rl-monitor 该账号正在被检查，跳过',
    );
    return;
  }
  if (error.code !== BROWSER_UNAVAILABLE) throw error;
  const batches = pendingBatches(account, deps.now(), 'blocked', error.message).map((batch) => ({
    ...batch,
    runId,
  }));
  await recordBatches(deps, account, batches);
  await startBackoff(deps, account.id);
}

async function startBackoff(deps: RlMonitorDeps, accountId: string): Promise<void> {
  await deps.db.rlAccount.update({
    where: { id: accountId },
    data: { backoffUntil: backoffUntil(deps.now(), RL_BACKOFF_HOURS) },
  });
}
