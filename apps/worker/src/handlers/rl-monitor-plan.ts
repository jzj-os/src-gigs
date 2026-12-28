import { compareRlSites } from '@os/core/rl';
import type { RlMonitorTrigger } from '@os/core';
import {
  RL_SITE_INTERVAL_MINUTES,
  RL_WINDOW_END_HOUR,
  RL_WINDOW_START_HOUR,
  shanghaiDayStart,
} from '@os/shared';

// 10-rl-monitor.md「每轮流程」：决定这一轮检查哪些账号（纯函数，不碰数据库与浏览器）。
// - 调度触发：只检查已启用且已开启调度、在检查时段内、按该站点间隔已到期的账号；
// - 手动 / CLI 触发：支持随时检查，不受时段与间隔限制；
// - 任何触发方式下：未启用的不检查；限流退避期内不检查；身份无法确认而暂停的不采集；
// - 浏览器关闭或电脑休眠期间错过的检查，恢复后由下一次调度对到期的账号各补查一次。
// 「连续错过两次预期检查即过期」由只读 MCP 按快照生成时间判定（stale），不在这里。

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
// 调度每 15 分钟一跳，cron 触发有秒级抖动：留 1 分钟宽限，
// 避免「差半秒没到间隔」被整轮跳过、实际变成两倍间隔
const DUE_GRACE_MS = MINUTE_MS;
const IDENTITY_PAUSE_REASON = 'identity_unknown';

export interface RlPlanAccount {
  readonly id: string;
  readonly site: string;
  readonly account: string;
  readonly enabled: boolean;
  readonly scheduleEnabled: boolean;
  readonly pausedReason: string | null;
  readonly backoffUntil: Date | null;
  readonly channelStates: readonly { readonly lastAttemptAt: Date | null }[];
}

export type RlPlanTrigger = RlMonitorTrigger;

export type RlSkipReason =
  | 'disabled'
  | 'schedule_off'
  | 'outside_window'
  | 'backoff'
  | 'identity_paused'
  | 'not_due';

export interface RlSkipped<T extends RlPlanAccount = RlPlanAccount> {
  readonly account: T;
  readonly reason: RlSkipReason;
}

export interface RlPlanSelection<T extends RlPlanAccount = RlPlanAccount> {
  /** 按平台交付顺序、同一平台按账号别名排列 */
  readonly due: readonly T[];
  readonly skipped: readonly RlSkipped<T>[];
}

export interface RlPlanOptions {
  readonly trigger: RlPlanTrigger;
  readonly now: Date;
  readonly site?: string | undefined;
  readonly account?: string | undefined;
}

export function hourInShanghai(now: Date): number {
  return Math.floor((now.getTime() - shanghaiDayStart(now).getTime()) / HOUR_MS);
}

export function isWithinRlWindow(now: Date): boolean {
  const hour = hourInShanghai(now);
  return hour >= RL_WINDOW_START_HOUR && hour < RL_WINDOW_END_HOUR;
}

/** 该账号任一栏目最近一次尝试的时间；从未检查过为 null */
export function lastAttemptOf(account: RlPlanAccount): Date | null {
  const attempts = account.channelStates.flatMap((state) =>
    state.lastAttemptAt === null ? [] : [state.lastAttemptAt.getTime()],
  );
  return attempts.length === 0 ? null : new Date(Math.max(...attempts));
}

export function backoffUntil(now: Date, hours: number): Date {
  return new Date(now.getTime() + hours * HOUR_MS);
}

function isDue(account: RlPlanAccount, now: Date): boolean {
  const last = lastAttemptOf(account);
  if (last === null) return true;
  const intervalMs =
    (RL_SITE_INTERVAL_MINUTES[account.site as keyof typeof RL_SITE_INTERVAL_MINUTES] ?? 1) * MINUTE_MS;
  return now.getTime() - last.getTime() >= intervalMs - DUE_GRACE_MS;
}

function inScope(account: RlPlanAccount, options: RlPlanOptions): boolean {
  if (options.site !== undefined && account.site !== options.site) return false;
  if (options.account !== undefined && account.account !== options.account) return false;
  return true;
}

function skipReason(account: RlPlanAccount, options: RlPlanOptions): RlSkipReason | null {
  if (!account.enabled) return 'disabled';
  if (account.backoffUntil !== null && account.backoffUntil.getTime() > options.now.getTime()) {
    return 'backoff';
  }
  if (account.pausedReason === IDENTITY_PAUSE_REASON) return 'identity_paused';
  if (options.trigger !== 'schedule') return null;
  if (!account.scheduleEnabled) return 'schedule_off';
  if (!isWithinRlWindow(options.now)) return 'outside_window';
  return isDue(account, options.now) ? null : 'not_due';
}

// 泛型保留调用方传入的账号行类型（处理器需要 headed、identityDigest 等字段）
export function selectRlAccounts<T extends RlPlanAccount>(
  accounts: readonly T[],
  options: RlPlanOptions,
): RlPlanSelection<T> {
  const due: T[] = [];
  const skipped: RlSkipped<T>[] = [];
  for (const account of accounts) {
    if (!inScope(account, options)) continue;
    const reason = skipReason(account, options);
    if (reason === null) due.push(account);
    else skipped.push({ account, reason });
  }
  const byOrder = (a: RlPlanAccount, b: RlPlanAccount): number =>
    compareRlSites(a.site, b.site) || a.account.localeCompare(b.account);
  return { due: [...due].sort(byOrder), skipped };
}
