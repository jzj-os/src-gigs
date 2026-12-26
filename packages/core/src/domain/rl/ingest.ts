import {
  isCompleteSuccess,
  type RlBatch,
  type RlBatchNoticeItem,
  type RlBatchProjectItem,
  type RlCheckStatus,
} from '@os/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../errors';
import type { Prisma } from '../../generated/client';
import { diffRlItems, type RlIncomingItem } from './diff';
import {
  applyRlDiff,
  noticeColumns,
  projectColumns,
  type RlApplyCounts,
  type RlApplyScope,
  type RlItemColumns,
  type RlItemVersion,
} from './ingest-items';
import { itemIdentity, type RlItemIdentity } from './item-key';
import { safeRlUrl } from './redact';

// 10-rl-monitor.md「数据与变化判定」：采集批次入库（单个数据库事务）。
// - 批次唯一键：账号 × runId × 栏目 × 筛选范围；重复上报返回 duplicate
// - 乱序重放：检查时间早于栏目最近一次尝试的批次返回 stale，不覆盖新状态
// - 仅 ok 且 complete 的批次替换基线；其余只更新栏目状态，保留基线
// - 登录失效 / 身份无法确认：暂停账号并只提醒一次；完整成功后解除暂停。
//   账号结论按时间定序，跨栏目延迟到达的旧批次不改变暂停
// 数据库不可用时整个事务失败，上一次成功的快照文件不受影响。

type Tx = Prisma.TransactionClient;
type AccountRef = {
  readonly id: string;
  readonly pausedReason: string | null;
  readonly authOutcomeAt: Date | null;
};

export type RlIngestOutcome = 'applied' | 'duplicate' | 'stale' | 'unknown_account';

export interface RlIngestResult {
  readonly outcome: RlIngestOutcome;
  /** 本次写入的事件与待发送提醒数量（outcome=applied 时有意义） */
  readonly eventsCreated: number;
  readonly remindersCreated: number;
}

// 账号级暂停原因，与批次状态同名。blocked 等由采集侧退避处理，不在这里暂停。
const PAUSE_BY_STATUS: Readonly<Partial<Record<RlCheckStatus, string>>> = {
  login_required: 'login_required',
  identity_unknown: 'identity_unknown',
};

// 单批最多 2000 条，逐条写入事件需要留足时间
const INGEST_TIMEOUT_MS = 30_000;

const NO_COUNTS: RlApplyCounts = { eventsCreated: 0, remindersCreated: 0 };

/** 批次里的一条条目归一后的样子：身份键、差异输入与要写入的列 */
interface Prepared {
  readonly identity: RlItemIdentity;
  readonly incoming: RlIncomingItem;
  readonly columns: RlItemColumns;
}

function toDate(iso: string | null): Date | null {
  return iso === null ? null : new Date(iso);
}

function prepareProject(site: RlBatch['site'], item: RlBatchProjectItem): Prepared {
  const url = safeRlUrl(site, item.url);
  const identity = itemIdentity({ id: item.id, title: item.title, url, direction: item.direction });
  return {
    identity,
    incoming: { identity, data: { state: item.state, deadline: toDate(item.deadline) } },
    columns: projectColumns(item, url),
  };
}

function prepareNotice(site: RlBatch['site'], item: RlBatchNoticeItem): Prepared {
  const url = safeRlUrl(site, item.url);
  const identity = itemIdentity({
    id: item.id,
    title: item.title,
    url,
    publishedAt: item.publishedAt,
  });
  // 未读与否不参与变化判定：通知的差异输入只有身份键
  return {
    identity,
    incoming: { identity, data: { state: null, deadline: null } },
    columns: noticeColumns(item, url),
  };
}

function prepareAll(batch: RlBatch): Prepared[] {
  return batch.channel === 'projects'
    ? batch.items.map((item) => prepareProject(batch.site, item))
    : batch.items.map((item) => prepareNotice(batch.site, item));
}

/**
 * 同一批次里落到同一身份键的条目只保留第一个（其余由差异判定记为疑似重复）。
 * 差异结果里的每个条目键都来自本批次，取不到说明两者不一致，属于程序错误，直接失败回滚。
 */
function versionLookup(prepared: readonly Prepared[]): (itemKey: string) => RlItemVersion {
  const versions = new Map<string, RlItemVersion>();
  for (const entry of prepared) {
    if (!versions.has(entry.identity.itemKey)) {
      versions.set(entry.identity.itemKey, { identity: entry.identity, columns: entry.columns });
    }
  }
  return (itemKey) => {
    const version = versions.get(itemKey);
    if (version === undefined) {
      throw new AppError('RL_INGEST_INVARIANT', '差异结果引用了本批次没有的条目');
    }
    return version;
  };
}

// 同一账号的入库按事务级咨询锁串行化：worker 与 CLI 并发上报同一批次时，
// 后到者会看到先到者写入的检查记录并返回 duplicate，而不是撞唯一约束。
async function lockAccount(tx: Tx, accountId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rl-account:${accountId}`}))`;
}

async function applyCompleteRead(
  tx: Tx,
  accountId: string,
  batch: RlBatch,
  checkedAt: Date,
  previousSuccessAt: Date | null,
): Promise<RlApplyCounts> {
  const existing = await tx.rlItem.findMany({
    where: { accountId, channel: batch.channel, scope: batch.scope },
  });
  const prepared = prepareAll(batch);
  const diff = diffRlItems({
    existing: existing.map((row) => ({
      id: row.id,
      itemKey: row.itemKey,
      state: row.state,
      deadline: row.deadline,
      missStreak: row.missStreak,
      changeSeq: row.changeSeq,
    })),
    incoming: prepared.map((entry) => entry.incoming),
    isFirstBaseline: previousSuccessAt === null,
  });
  const scope: RlApplyScope = {
    tx,
    accountId,
    channel: batch.channel,
    scope: batch.scope,
    checkedAt,
  };
  return applyRlDiff({ scope, diff, versionOf: versionLookup(prepared) });
}

async function saveChannelState(
  tx: Tx,
  accountId: string,
  batch: RlBatch,
  checkedAt: Date,
  complete: boolean,
): Promise<void> {
  const attempt = {
    lastRunId: batch.runId,
    lastAttemptAt: checkedAt,
    lastStatus: batch.status,
    lastCoverage: batch.coverage,
    lastDetail: batch.detail ?? null,
  };
  const success = complete ? { lastSuccessAt: checkedAt } : {};
  await tx.rlChannelState.upsert({
    where: { accountId_channel_scope: { accountId, channel: batch.channel, scope: batch.scope } },
    create: {
      accountId,
      channel: batch.channel,
      scope: batch.scope,
      ...attempt,
      lastSuccessAt: complete ? checkedAt : null,
    },
    update: { ...attempt, ...success },
  });
}

// 账号级结果按「账号结论时间」定序：暂停是账号级状态，而乱序判定只按栏目做，
// 跨栏目延迟到达的批次可能比另一个栏目已记录的登录失效 / 恢复更早。
// 比已记录结论更早的批次只更新自己栏目的状态，不改变账号暂停。
//   完整成功 → 解除暂停；登录失效 / 身份无法确认 → 进入该状态时暂停并提醒一次（同状态只推进时间）。
async function applyAccountOutcome(
  tx: Tx,
  account: AccountRef,
  batch: RlBatch,
  complete: boolean,
  checkedAt: Date,
): Promise<RlApplyCounts> {
  const pause = complete ? null : PAUSE_BY_STATUS[batch.status];
  // blocked / 网络错误等不涉及账号认证，不产生账号结论
  if (pause === undefined) return NO_COUNTS;
  if (account.authOutcomeAt !== null && checkedAt < account.authOutcomeAt) return NO_COUNTS;

  if (pause === null || account.pausedReason === pause) {
    await tx.rlAccount.update({
      where: { id: account.id },
      data: { pausedReason: pause, authOutcomeAt: checkedAt },
    });
    return NO_COUNTS;
  }
  await tx.rlAccount.update({
    where: { id: account.id },
    data: { pausedReason: pause, authOutcomeAt: checkedAt },
  });
  await tx.rlReminder.create({ data: { accountId: account.id, kind: pause } });
  return { eventsCreated: 0, remindersCreated: 1 };
}

async function ingestInTransaction(tx: Tx, batch: RlBatch): Promise<RlIngestResult> {
  const found = await tx.rlAccount.findUnique({
    where: { site_account: { site: batch.site, account: batch.account } },
    select: { id: true },
  });
  if (found === null) return { outcome: 'unknown_account', eventsCreated: 0, remindersCreated: 0 };
  await lockAccount(tx, found.id);
  const account: AccountRef = await tx.rlAccount.findUniqueOrThrow({
    where: { id: found.id },
    select: { id: true, pausedReason: true, authOutcomeAt: true },
  });

  const batchKey = {
    accountId: found.id,
    runId: batch.runId,
    channel: batch.channel,
    scope: batch.scope,
  };
  if (
    (await tx.rlCheck.findUnique({ where: { accountId_runId_channel_scope: batchKey } })) !== null
  ) {
    return { outcome: 'duplicate', eventsCreated: 0, remindersCreated: 0 };
  }
  const stateKey = { accountId: found.id, channel: batch.channel, scope: batch.scope };
  const state = await tx.rlChannelState.findUnique({
    where: { accountId_channel_scope: stateKey },
  });
  const checkedAt = new Date(batch.checkedAt);
  if (state !== null && state.lastAttemptAt !== null && checkedAt < state.lastAttemptAt) {
    return { outcome: 'stale', eventsCreated: 0, remindersCreated: 0 };
  }

  await tx.rlCheck.create({
    data: {
      ...batchKey,
      checkedAt,
      status: batch.status,
      coverage: batch.coverage,
      pages: batch.pages,
      itemCount: batch.items.length,
      detail: batch.detail ?? null,
    },
  });
  const complete = isCompleteSuccess(batch.status, batch.coverage);
  const itemCounts = complete
    ? await applyCompleteRead(tx, found.id, batch, checkedAt, state?.lastSuccessAt ?? null)
    : NO_COUNTS;
  await saveChannelState(tx, found.id, batch, checkedAt, complete);
  const accountCounts = await applyAccountOutcome(tx, account, batch, complete, checkedAt);
  return {
    outcome: 'applied',
    eventsCreated: itemCounts.eventsCreated + accountCounts.eventsCreated,
    remindersCreated: itemCounts.remindersCreated + accountCounts.remindersCreated,
  };
}

export async function ingestRlBatch(db: Db, batch: RlBatch): Promise<RlIngestResult> {
  return db.$transaction((tx) => ingestInTransaction(tx, batch), { timeout: INGEST_TIMEOUT_MS });
}
