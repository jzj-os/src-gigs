// 03-domain.md §5.1：采集入库。对每条 NormalizedOpportunity 在独立事务中：
// 已存在 → 按 §3.4 更新（跳过 userEditedFields）；新建 → 跨来源重复 / 预筛排除 /
// 正常创建（事件 + autoAnalyze 入队）。单条失败计 detailFailed 继续下一条。
import type { NormalizedOpportunity, Preference } from '@os/shared';

import { AppError } from '../errors';
import { appendEvent } from '../events/outbox';
import { enqueue } from '../queue';
import type { Prisma, Opportunity } from '../generated/client';
import { contentHash } from './content-hash';
import { fingerprint } from './fingerprint';

import { prefilter } from './prefilter';
import { readSettings } from './settings';
import type { DomainCtx } from './services/ctx';

export interface IngestStats {
  readonly created: number;
  readonly updated: number;
  readonly skipped: number;
  readonly detailFailed: number;
}

// §3.4 可变字段：标题、描述、详情正文、预算、截止时间、标签
interface MutableUpdate {
  title?: string;
  description?: string;
  detailText?: string | null;
  budgetMinCents?: number | null;
  budgetMaxCents?: number | null;
  budgetText?: string | null;
  deadlineAt?: Date | null;
  tags?: string[];
}

const INITIAL_STATS: IngestStats = { created: 0, updated: 0, skipped: 0, detailFailed: 0 };

export async function ingestCollected(
  ctx: DomainCtx,
  sourceCode: string,
  items: readonly NormalizedOpportunity[],
): Promise<IngestStats> {
  const source = await ctx.db.source.findUnique({ where: { code: sourceCode } });
  if (source === null) {
    throw new AppError('SOURCE_NOT_FOUND', `来源不存在：${sourceCode}`, { httpStatus: 500 });
  }
  const { preference } = await readSettings(ctx.db);
  const now = ctx.now();

  let stats = INITIAL_STATS;
  const queuedIds: string[] = [];
  for (const item of items) {
    try {
      const outcome = await ingestOne(ctx, source.id, sourceCode, preference, now, item);
      if (outcome.queuedId !== null) queuedIds.push(outcome.queuedId);
      stats = {
        created: stats.created + outcome.created,
        updated: stats.updated + outcome.updated,
        skipped: stats.skipped + outcome.skipped,
        detailFailed: stats.detailFailed,
      };
    } catch {
      stats = { ...stats, detailFailed: stats.detailFailed + 1 };
    }
  }
  if (ctx.boss !== null) {
    for (const id of queuedIds) {
      await enqueue(ctx.boss, 'analysis', { opportunityId: id });
    }
  }
  return stats;
}

// 单条入库。返回计数增量与需要入队的新商机 id。
async function ingestOne(
  ctx: DomainCtx,
  sourceId: string,
  sourceCode: string,
  preference: Preference,
  now: Date,
  item: NormalizedOpportunity,
): Promise<{ created: number; updated: number; skipped: number; queuedId: string | null }> {
  return ctx.db.$transaction(async (tx) => {
    const existing =
      item.externalId === null
        ? null
        : await tx.opportunity.findUnique({
            where: { sourceId_sourceExternalId: { sourceId, sourceExternalId: item.externalId } },
          });
    if (existing !== null) {
      return updateExisting(tx, existing, item, now);
    }
    return createNew(ctx, tx, sourceId, sourceCode, preference, now, item);
  });
}

// §3.4：已存在 → 更新 lastSeenAt；contentHash 变化时更新可变字段，
// 跳过 userEditedFields 中的字段。
async function updateExisting(
  tx: Prisma.TransactionClient,
  existing: Opportunity,
  item: NormalizedOpportunity,
  now: Date,
): Promise<Outcome> {
  const nextHash = contentHash(item);
  if (nextHash === existing.contentHash) {
    // tags 是展示性元数据（如八戒兼职的工作日期要求项），随采集合并更新；
    // 不改 contentHash，避免触发无谓的重分析
    const tagsChanged =
      item.tags.length !== existing.tags.length ||
      item.tags.some((tag, i) => tag !== existing.tags[i]);
    await tx.opportunity.update({
      where: { id: existing.id },
      data: { lastSeenAt: now, ...(tagsChanged ? { tags: [...item.tags] } : {}) },
    });
    return tagsChanged
      ? { created: 0, updated: 1, skipped: 0, queuedId: null }
      : { created: 0, updated: 0, skipped: 1, queuedId: null };
  }
  const update = buildMutableUpdate(existing, item);
  const updatedAnything = Object.keys(update).length > 0;
  await tx.opportunity.update({
    where: { id: existing.id },
    data: { ...update, contentHash: nextHash, lastSeenAt: now },
  });
  return {
    created: 0,
    updated: updatedAnything ? 1 : 0,
    skipped: updatedAnything ? 0 : 1,
    queuedId: null,
  };
}

// 构造可变字段更新：只包含值实际变化且不在 userEditedFields 中的字段。
function buildMutableUpdate(existing: Opportunity, item: NormalizedOpportunity): MutableUpdate {
  const editable = new Set(existing.userEditedFields);
  const update: {
    title?: string;
    description?: string;
    detailText?: string | null;
    budgetMinCents?: number | null;
    budgetMaxCents?: number | null;
    budgetText?: string | null;
    deadlineAt?: Date | null;
    tags?: string[];
  } = {};
  if (!editable.has('title') && existing.title !== item.title) update.title = item.title;
  if (!editable.has('description') && existing.description !== item.description)
    update.description = item.description;
  if (!editable.has('detailText') && existing.detailText !== item.detailText)
    update.detailText = item.detailText;
  if (!editable.has('budgetMinCents') && existing.budgetMinCents !== item.budgetMinCents)
    update.budgetMinCents = item.budgetMinCents;
  if (!editable.has('budgetMaxCents') && existing.budgetMaxCents !== item.budgetMaxCents)
    update.budgetMaxCents = item.budgetMaxCents;
  if (!editable.has('budgetText') && existing.budgetText !== item.budgetText)
    update.budgetText = item.budgetText;
  if (
    !editable.has('deadlineAt') &&
    (existing.deadlineAt?.getTime() ?? null) !== (item.deadlineAt?.getTime() ?? null)
  )
    update.deadlineAt = item.deadlineAt;
  if (!editable.has('tags') && differing(existing.tags, item.tags)) update.tags = item.tags;
  return update;
}

function differing(a: readonly string[], b: readonly string[]): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

// §3.3 / §5.1：新建。先查跨来源重复，再预筛，最后正常创建（事件 + autoAnalyze）。
async function createNew(
  ctx: DomainCtx,
  tx: Prisma.TransactionClient,
  sourceId: string,
  sourceCode: string,
  preference: Preference,
  now: Date,
  item: NormalizedOpportunity,
): Promise<Outcome> {
  const fp = fingerprint(item.title, item.description);
  const duplicate = await tx.opportunity.findFirst({
    where: { fingerprint: fp, sourceId: { not: sourceId }, duplicateOfId: null },
    orderBy: { firstSeenAt: 'asc' },
  });
  const excludedReason =
    duplicate !== null ? 'duplicate' : prefilter(item, preference, now).excludedReason;
  const analysisStatus =
    excludedReason !== null
      ? ('skipped' as const)
      : preference.autoAnalyze
        ? ('queued' as const)
        : ('none' as const);

  const created = await tx.opportunity.create({
    data: {
      sourceId,
      sourceExternalId: item.externalId,
      sourceUrl: item.sourceUrl,
      // 结论导向（用户需求 2026-12-01）：预筛排除（非重复）直接建为 rejected，
      // 强理由在 prefilterReason，默认列表视图不再出现
      ...(excludedReason !== null && excludedReason !== 'duplicate'
        ? { status: 'rejected' as const }
        : {}),
      fingerprint: fp,
      contentHash: contentHash(item),
      title: item.title,
      description: item.description,
      detailText: item.detailText,
      budgetMinCents: item.budgetMinCents,
      budgetMaxCents: item.budgetMaxCents,
      budgetText: item.budgetText,
      durationDays: item.durationDays,
      publishedAt: item.publishedAt,
      deadlineAt: item.deadlineAt,
      tags: item.tags,
      analysisStatus,
      prefilterReason: excludedReason,
      duplicateOfId: duplicate?.id ?? null,
    },
  });
  if (excludedReason === null) {
    await appendEvent(tx, 'opportunity.created', created.id, {
      opportunityId: created.id,
      sourceCode,
      title: item.title,
      budgetText: item.budgetText,
      url: item.sourceUrl,
    });
  }
  return {
    created: excludedReason === null ? 1 : 0,
    updated: 0,
    skipped: excludedReason === null ? 0 : 1,
    queuedId: analysisStatus === 'queued' ? created.id : null,
  };
}

type Outcome = { created: number; updated: number; skipped: number; queuedId: string | null };
