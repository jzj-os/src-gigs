import {
  RL_ITEM_STATES,
  shanghaiIso,
  type RlBatchNoticeItem,
  type RlBatchProjectItem,
  type RlEventKind,
  type RlItemState,
  type RlNoticeItem,
  type RlProjectItem,
} from '@os/shared';

import type { Prisma } from '../../generated/client';
import { cleanPlatformText, cleanPlatformTitle } from './platform-text';
import { isAlertingEvent, type RlDiff } from './diff';
import type { RlItemIdentity } from './item-key';

// 10-rl-monitor.md「数据与变化判定」：把一次完整读取的差异落库。
// 每次有效变化在同一事务里写事件及待发送提醒；首版只记录提醒，不投递。
// 事件内嵌当时的脱敏条目快照，条目后来从列表消失也可回查。

type Tx = Prisma.TransactionClient;
type Channel = 'projects' | 'notices';
type EventDraft = { readonly kind: RlEventKind; readonly seq: number };

/** 条目的可更新业务字段（通知没有的项恒为 null） */
export interface RlItemColumns {
  readonly title: string;
  readonly url: string | null;
  readonly state: string | null;
  readonly rawState: string | null;
  readonly deadline: Date | null;
  readonly direction: string | null;
  readonly requirement: string | null;
  readonly quota: string | null;
  readonly reward: string | null;
  readonly summary: string | null;
  readonly publishedAt: Date | null;
  readonly unread: boolean | null;
}

export type RlEventItem = RlProjectItem | RlNoticeItem;

export interface RlApplyScope {
  readonly tx: Tx;
  readonly accountId: string;
  readonly channel: Channel;
  readonly scope: string;
  /** 事件时间与条目的首次 / 最近看到时间都取批次的检查时间 */
  readonly checkedAt: Date;
}

export interface RlItemVersion {
  readonly identity: RlItemIdentity;
  readonly columns: RlItemColumns;
}

export interface RlApplyInput {
  readonly scope: RlApplyScope;
  readonly diff: RlDiff;
  /** 按身份键取本次读到的条目内容（同一批次里疑似重复的只保留第一个） */
  readonly versionOf: (itemKey: string) => RlItemVersion;
}

export interface RlApplyCounts {
  readonly eventsCreated: number;
  readonly remindersCreated: number;
}

const NO_COUNTS: RlApplyCounts = { eventsCreated: 0, remindersCreated: 0 };

function addCounts(a: RlApplyCounts, b: RlApplyCounts): RlApplyCounts {
  return {
    eventsCreated: a.eventsCreated + b.eventsCreated,
    remindersCreated: a.remindersCreated + b.remindersCreated,
  };
}

const NULL_COLUMNS = {
  state: null,
  rawState: null,
  deadline: null,
  direction: null,
  requirement: null,
  quota: null,
  reward: null,
  summary: null,
  publishedAt: null,
  unread: null,
} as const;

function toDate(iso: string | null): Date | null {
  return iso === null ? null : new Date(iso);
}

export function projectColumns(item: RlBatchProjectItem, url: string | null): RlItemColumns {
  return {
    ...NULL_COLUMNS,
    title: cleanPlatformTitle(item.title),
    url,
    state: item.state,
    rawState: cleanPlatformText(item.rawState),
    deadline: toDate(item.deadline),
    direction: cleanPlatformText(item.direction),
    requirement: cleanPlatformText(item.requirement),
    quota: cleanPlatformText(item.quota),
    reward: cleanPlatformText(item.reward),
  };
}

export function noticeColumns(item: RlBatchNoticeItem, url: string | null): RlItemColumns {
  return {
    ...NULL_COLUMNS,
    title: cleanPlatformTitle(item.title),
    url,
    summary: cleanPlatformText(item.summary),
    publishedAt: toDate(item.publishedAt),
    unread: item.unread,
  };
}

function toItemState(state: string | null): RlItemState | null {
  if (state === null) return null;
  return (RL_ITEM_STATES as readonly string[]).includes(state) ? (state as RlItemState) : 'unknown';
}

/** 事件里内嵌的脱敏条目快照：只含导出契约里的字段 */
export function eventItem(channel: Channel, itemKey: string, columns: RlItemColumns): RlEventItem {
  if (channel === 'notices') {
    return { id: itemKey, title: columns.title, url: columns.url, unread: columns.unread };
  }
  return {
    id: itemKey,
    title: columns.title,
    url: columns.url,
    state: toItemState(columns.state),
    rawState: columns.rawState,
    deadline: columns.deadline === null ? null : shanghaiIso(columns.deadline),
  };
}

async function writeEvent(
  scope: RlApplyScope,
  item: { readonly id: string; readonly itemKey: string },
  event: EventDraft,
  columns: RlItemColumns,
): Promise<RlApplyCounts> {
  const created = await scope.tx.rlEvent.create({
    data: {
      itemId: item.id,
      accountId: scope.accountId,
      channel: scope.channel,
      scope: scope.scope,
      itemKey: item.itemKey,
      seq: event.seq,
      kind: event.kind,
      at: scope.checkedAt,
      item: eventItem(scope.channel, item.itemKey, columns),
    },
    select: { id: true },
  });
  if (!isAlertingEvent(event.kind)) return { eventsCreated: 1, remindersCreated: 0 };
  await scope.tx.rlReminder.create({
    data: { eventId: created.id, accountId: scope.accountId, kind: event.kind },
  });
  return { eventsCreated: 1, remindersCreated: 1 };
}

// 顺序写入，保证 seq 与事件 id 的时间顺序一致（同一事务内不并发）
async function writeEvents(
  scope: RlApplyScope,
  item: { readonly id: string; readonly itemKey: string },
  events: readonly EventDraft[],
  columns: RlItemColumns,
): Promise<RlApplyCounts> {
  let counts = NO_COUNTS;
  for (const event of events) {
    counts = addCounts(counts, await writeEvent(scope, item, event, columns));
  }
  return counts;
}

async function applyCreate(
  input: RlApplyInput,
  create: RlDiff['creates'][number],
): Promise<RlApplyCounts> {
  const version = input.versionOf(create.identity.itemKey);
  const { scope } = input;
  const created = await scope.tx.rlItem.create({
    data: {
      accountId: scope.accountId,
      channel: scope.channel,
      scope: scope.scope,
      itemKey: create.identity.itemKey,
      keyKind: create.identity.keyKind,
      suspectedDuplicate: create.suspectedDuplicate,
      ...version.columns,
      firstSeenAt: scope.checkedAt,
      lastSeenAt: scope.checkedAt,
      changeSeq: create.events.length,
    },
    select: { id: true },
  });
  return writeEvents(
    scope,
    { id: created.id, itemKey: create.identity.itemKey },
    create.events,
    version.columns,
  );
}

async function applyUpdate(
  input: RlApplyInput,
  update: RlDiff['updates'][number],
): Promise<RlApplyCounts> {
  const version = input.versionOf(update.existing.itemKey);
  const { scope } = input;
  const updated = await scope.tx.rlItem.update({
    where: { id: update.existing.id },
    data: {
      ...version.columns,
      suspectedDuplicate: update.suspectedDuplicate,
      missStreak: 0,
      lastSeenAt: scope.checkedAt,
      changeSeq: update.existing.changeSeq + update.events.length,
    },
    select: { id: true },
  });
  return writeEvents(
    scope,
    { id: updated.id, itemKey: update.existing.itemKey },
    update.events,
    version.columns,
  );
}

async function applyMiss(
  input: RlApplyInput,
  miss: RlDiff['misses'][number],
): Promise<RlApplyCounts> {
  const { scope } = input;
  const row = await scope.tx.rlItem.update({
    where: { id: miss.existing.id },
    data: { missStreak: miss.missStreak, changeSeq: miss.existing.changeSeq + miss.events.length },
    select: {
      id: true,
      itemKey: true,
      title: true,
      url: true,
      state: true,
      rawState: true,
      deadline: true,
      unread: true,
    },
  });
  // 未见事件内嵌的是条目最后一次被看到时的内容
  const columns: RlItemColumns = {
    ...NULL_COLUMNS,
    title: row.title,
    url: row.url,
    state: row.state,
    rawState: row.rawState,
    deadline: row.deadline,
    unread: row.unread,
  };
  return writeEvents(scope, { id: row.id, itemKey: row.itemKey }, miss.events, columns);
}

export async function applyRlDiff(input: RlApplyInput): Promise<RlApplyCounts> {
  let counts = NO_COUNTS;
  for (const create of input.diff.creates)
    counts = addCounts(counts, await applyCreate(input, create));
  for (const update of input.diff.updates)
    counts = addCounts(counts, await applyUpdate(input, update));
  for (const miss of input.diff.misses) counts = addCounts(counts, await applyMiss(input, miss));
  return counts;
}
