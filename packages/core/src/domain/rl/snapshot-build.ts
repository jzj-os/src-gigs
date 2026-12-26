import {
  RL_ITEM_STATES,
  RL_MAX_EVENTS,
  RL_MAX_ITEMS_PER_CHANNEL,
  RL_SCHEMA_VERSION,
  RL_SCOPES,
  RlNoticeItemSchema,
  RlProjectItemSchema,
  RlSiteSchema,
  RlSnapshotSchema,
  isRlSite,
  shanghaiHistoryFrom,
  shanghaiIso,
  type RlChannel,
  type RlEventKind,
  type RlEvent,
  type RlItemState,
  type RlNoticeItem,
  type RlProjectItem,
  type RlSite,
  type RlSnapshot,
} from '@os/shared';
import { z } from 'zod';

import type { Db } from '../../db/client';
import { Prisma } from '../../generated/client';
import { safeRlUrl } from './redact';
import { compareRlChannels, compareRlSites } from './site-order';

// 10-rl-monitor.md「本机汇总」：从数据库构建导出快照（纯读取，不写文件）。
// 只导出已启用账号；条目是最近一次完整读取里仍在的；事件是窗口内的，内嵌当时的脱敏条目。

type Reader = Pick<Db, 'rlAccount' | 'rlItem' | 'rlEvent'>;
type ChannelName = 'projects' | 'notices';

const BUILD_TIMEOUT_MS = 30_000;
const RlScopeSchema = z.enum(RL_SCOPES);

export interface RlBuildOptions {
  readonly now: Date;
  /** 仅测试使用：读到栏目状态之后暂停，用于验证导出读取的一致性 */
  readonly afterStatesRead?: () => Promise<void>;
}

export async function buildRlSnapshot(db: Db, options: RlBuildOptions): Promise<RlSnapshot> {
  const windowStart = shanghaiHistoryFrom(options.now);
  // 栏目状态、条目、事件必须来自同一时刻：放在同一个可重复读事务里读取。
  // 否则导出途中提交的采集批次会让「栏目声称的成功时间」和「条目」对不上。
  const built = await db.$transaction(
    async (tx) => {
      const { channels, accountIds } = await loadChannels(tx, options);
      const loaded = await loadEvents(tx, accountIds, windowStart, options.now);
      return { channels, events: loaded.events, historyFrom: loaded.historyFrom };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: BUILD_TIMEOUT_MS },
  );
  // 导出结果整体过一遍契约：结构与 rl-v1.example.json 不一致时宁可失败，不出残缺文件
  return RlSnapshotSchema.parse({
    schemaVersion: RL_SCHEMA_VERSION,
    generatedAt: shanghaiIso(options.now),
    historyFrom: shanghaiIso(built.historyFrom),
    channels: built.channels,
    events: built.events,
  });
}

function toItemState(state: string | null): RlItemState | null {
  if (state === null) return null;
  return (RL_ITEM_STATES as readonly string[]).includes(state) ? (state as RlItemState) : 'unknown';
}

function optionalIso(date: Date | null): string | null {
  return date === null ? null : shanghaiIso(date);
}

interface Owner {
  readonly site: RlSite;
  readonly account: string;
}

type ItemRow = {
  readonly itemKey: string;
  readonly title: string;
  readonly url: string | null;
  readonly state: string | null;
  readonly rawState: string | null;
  readonly deadline: Date | null;
  readonly unread: boolean | null;
};

/** 当前列表 = 最近一次完整读取里仍在的条目（missStreak=0） */
async function currentItems(
  reader: Reader,
  accountId: string,
  channel: ChannelName,
  scope: string,
): Promise<ItemRow[]> {
  return reader.rlItem.findMany({
    where: { accountId, channel, scope, missStreak: 0 },
    orderBy: [{ lastSeenAt: 'desc' }, { itemKey: 'asc' }],
    take: RL_MAX_ITEMS_PER_CHANNEL,
    select: {
      itemKey: true,
      title: true,
      url: true,
      state: true,
      rawState: true,
      deadline: true,
      unread: true,
    },
  });
}

// 链接再过一次站内白名单才导出
const toProjectItem =
  (site: RlSite) =>
  (row: ItemRow): RlProjectItem => ({
    id: row.itemKey,
    title: row.title,
    url: safeRlUrl(site, row.url),
    state: toItemState(row.state),
    rawState: row.rawState,
    deadline: optionalIso(row.deadline),
  });

const toNoticeItem =
  (site: RlSite) =>
  (row: ItemRow): RlNoticeItem => ({
    id: row.itemKey,
    title: row.title,
    url: safeRlUrl(site, row.url),
    unread: row.unread,
  });

async function loadChannels(
  reader: Reader,
  options: RlBuildOptions,
): Promise<{ channels: RlChannel[]; accountIds: string[] }> {
  // 平台按交付顺序排列（与设计表一致），同一平台内按账号别名
  const accounts = (
    await reader.rlAccount.findMany({ where: { enabled: true }, include: { channelStates: true } })
  ).sort((a, b) => compareRlSites(a.site, b.site) || a.account.localeCompare(b.account));
  await options.afterStatesRead?.();
  const channels: RlChannel[] = [];
  const accountIds: string[] = [];
  for (const account of accounts) {
    const parsedSite = RlSiteSchema.safeParse(account.site);
    if (!parsedSite.success || !isRlSite(parsedSite.data)) continue;
    const owner: Owner = { site: parsedSite.data, account: account.account };
    accountIds.push(account.id);
    const states = [...account.channelStates].sort((a, b) =>
      compareRlChannels(a.channel, b.channel),
    );
    for (const state of states) {
      // 从未尝试过的栏目没有可报告的状态，不导出
      if (
        state.lastAttemptAt === null ||
        state.lastStatus === null ||
        state.lastCoverage === null
      ) {
        continue;
      }
      const scope = RlScopeSchema.safeParse(state.scope);
      if (!scope.success) continue;
      const attempt = {
        scope: scope.data,
        checkedAt: shanghaiIso(state.lastAttemptAt),
        lastSuccessAt: optionalIso(state.lastSuccessAt),
        status: state.lastStatus,
        coverage: state.lastCoverage,
      };
      const rows = await currentItems(reader, account.id, state.channel, state.scope);
      channels.push(
        state.channel === 'projects'
          ? {
              ...owner,
              channel: 'projects',
              ...attempt,
              items: rows.map(toProjectItem(owner.site)),
            }
          : { ...owner, channel: 'notices', ...attempt, items: rows.map(toNoticeItem(owner.site)) },
      );
    }
  }
  return { channels, accountIds };
}

interface EventRow {
  readonly id: string;
  readonly scope: string;
  readonly kind: RlEventKind;
  readonly channel: ChannelName;
  readonly at: Date;
  readonly item: unknown;
  readonly account: { readonly site: string; readonly account: string };
}

/** 内嵌条目从 JSON 列读出后重新校验 */
function toEvent(row: EventRow): RlEvent | null {
  const scope = RlScopeSchema.safeParse(row.scope);
  if (!scope.success) return null;
  const common = {
    site: RlSiteSchema.parse(row.account.site),
    account: row.account.account,
    scope: scope.data,
    eventId: `ev-${row.id}`,
    kind: row.kind,
    at: shanghaiIso(row.at),
  };
  return row.channel === 'projects'
    ? { ...common, channel: 'projects', item: RlProjectItemSchema.parse(row.item) }
    : { ...common, channel: 'notices', item: RlNoticeItemSchema.parse(row.item) };
}

/**
 * 窗口内（windowStart 起）的事件，按时间升序；数量超过上限时保留最近的。
 * 截断按时间边界整组丢弃，并把 historyFrom 收紧到保留下来的最早一条，
 * 这样「起点之后的事件是完整的」始终成立，查询更早的起点会被提示历史被截断。
 */
async function loadEvents(
  reader: Reader,
  accountIds: readonly string[],
  windowStart: Date,
  now: Date,
): Promise<{ events: RlEvent[]; historyFrom: Date }> {
  if (accountIds.length === 0) return { events: [], historyFrom: windowStart };
  const rows = await reader.rlEvent.findMany({
    where: { accountId: { in: [...accountIds] }, at: { gte: windowStart } },
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    take: RL_MAX_EVENTS + 1,
    // 事件所属账号已按站点清单校验过；这里再解析一次只为收窄类型
    include: { account: { select: { site: true, account: true } } },
  });
  const firstDropped = rows.length > RL_MAX_EVENTS ? rows[RL_MAX_EVENTS] : undefined;
  if (firstDropped === undefined) {
    return {
      events: [...rows].reverse().flatMap((row) => toEvent(row) ?? []),
      historyFrom: windowStart,
    };
  }
  // 第一条被丢的事件所在时刻整组都不保留
  const kept = rows.filter((row) => row.at > firstDropped.at);
  const earliestKept = kept[kept.length - 1];
  return {
    events: [...kept].reverse().flatMap((row) => toEvent(row) ?? []),
    historyFrom: earliestKept === undefined ? now : earliestKept.at,
  };
}
