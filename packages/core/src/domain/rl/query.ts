import {
  isCompleteSuccess,
  shanghaiDayStart,
  shanghaiIso,
  type QueryRlInput,
  type RlChannel,
  type RlChannelName,
  type RlEvent,
  type RlNoticeItem,
  type RlProjectItem,
  type RlQueryOk,
  type RlSite,
  type RlSnapshot,
  type RlView,
  type RlWarning,
} from '@os/shared';

import { safeRlUrl } from './redact';

// 10-rl-monitor.md「只读 MCP 契约 v1」：对已解析快照的纯查询（无 I/O）。
// overview=当前列表+今日事件；projects/notices=仅该栏目；changes=时间段事件+覆盖情况；
// health=各栏目状态。所有视图保留失败记录；按 site 同时过滤栏目与事件。

type QueryChannel = RlQueryOk['channels'][number];
type Scoped = { readonly site: RlSite; readonly channel: RlChannelName };
interface Scope {
  readonly site: RlSite | undefined;
  readonly channel: RlChannelName | undefined;
}

// 快照过期判定：最密的阶段每 15 分钟检查一次，连续错过两次即视为过期。
export const RL_STALE_AFTER_MS = 30 * 60 * 1000;
const STALE_AFTER_MINUTES = RL_STALE_AFTER_MS / (60 * 1000);

// 只看单一栏目的视图；其余视图不限栏目
const CHANNEL_OF_VIEW: Readonly<Partial<Record<RlView, RlChannelName>>> = {
  projects: 'projects',
  notices: 'notices',
};

function inScope(scope: Scope, entry: Scoped): boolean {
  if (scope.site !== undefined && entry.site !== scope.site) return false;
  return scope.channel === undefined || entry.channel === scope.channel;
}

/** 事件窗口起点：health 无事件；changes 取 since（省略为上海当日零点）；其余为上海当日零点 */
function resolveSince(input: QueryRlInput, now: Date): Date | null {
  if (input.view === 'health') return null;
  if (input.view === 'changes' && input.since !== undefined) return new Date(input.since);
  return shanghaiDayStart(now);
}

function redactProject(site: RlSite, item: RlProjectItem): RlProjectItem {
  return { ...item, url: safeRlUrl(site, item.url) };
}

function redactNotice(site: RlSite, item: RlNoticeItem): RlNoticeItem {
  return { ...item, url: safeRlUrl(site, item.url) };
}

function redactEvent(event: RlEvent): RlEvent {
  return event.channel === 'projects'
    ? { ...event, item: redactProject(event.site, event.item) }
    : { ...event, item: redactNotice(event.site, event.item) };
}

// itemsHistorical：最近一次检查不是完整成功时，条目来自上次成功的基线，只能当历史看。
function toQueryChannel(channel: RlChannel, view: RlView): QueryChannel {
  const itemsHistorical = !isCompleteSuccess(channel.status, channel.coverage);
  const keepsItems = view !== 'changes' && view !== 'health';
  if (channel.channel === 'projects') {
    const items = keepsItems ? channel.items.map((item) => redactProject(channel.site, item)) : [];
    return { ...channel, itemsHistorical, items };
  }
  const items = keepsItems ? channel.items.map((item) => redactNotice(channel.site, item)) : [];
  return { ...channel, itemsHistorical, items };
}

// 同一时刻的事件先项目后通知（与简报「先项目、后通知」的阅读次序一致），再按 eventId。
const CHANNEL_ORDER: Readonly<Record<RlChannelName, number>> = { projects: 0, notices: 1 };

function compareEvents(a: RlEvent, b: RlEvent): number {
  const byTime = new Date(a.at).getTime() - new Date(b.at).getTime();
  if (byTime !== 0) return byTime;
  const byChannel = CHANNEL_ORDER[a.channel] - CHANNEL_ORDER[b.channel];
  if (byChannel !== 0) return byChannel;
  return a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0;
}

function buildWarnings(snapshot: RlSnapshot, since: Date | null, now: Date): RlWarning[] {
  const warnings: RlWarning[] = [];
  if (since !== null && since.getTime() < new Date(snapshot.historyFrom).getTime()) {
    warnings.push({
      code: 'history_truncated',
      message: `事件历史只保留自 ${snapshot.historyFrom} 起；更早的事件不在快照里，不能据此判断此前没有。`,
    });
  }
  if (now.getTime() - new Date(snapshot.generatedAt).getTime() > RL_STALE_AFTER_MS) {
    warnings.push({
      code: 'stale',
      message: `快照生成于 ${snapshot.generatedAt}，已超过 ${STALE_AFTER_MINUTES} 分钟没有更新；数据可能已过期，不要据此断言当前没有项目。`,
    });
  }
  return warnings;
}

export function queryRlSnapshot(snapshot: RlSnapshot, input: QueryRlInput, now: Date): RlQueryOk {
  const scope: Scope = { site: input.site, channel: CHANNEL_OF_VIEW[input.view] };
  const since = resolveSince(input, now);
  const sinceMs = since?.getTime();
  return {
    status: 'ok',
    view: input.view,
    site: input.site ?? null,
    since: since === null ? null : shanghaiIso(since),
    schemaVersion: snapshot.schemaVersion,
    generatedAt: snapshot.generatedAt,
    historyFrom: snapshot.historyFrom,
    channels: snapshot.channels
      .filter((channel) => inScope(scope, channel))
      .map((channel) => toQueryChannel(channel, input.view)),
    events:
      sinceMs === undefined
        ? []
        : snapshot.events
            .filter((event) => inScope(scope, event) && new Date(event.at).getTime() >= sinceMs)
            .map(redactEvent)
            .sort(compareEvents),
    warnings: buildWarnings(snapshot, since, now),
  };
}
