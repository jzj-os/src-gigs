// 03-domain.md §8 / §5.1：手动录入商机。source='manual'，过预筛，
// 写 opportunity.created 事件；pref.autoAnalyze 时 analysisStatus=queued，
// 事务提交后入队 analysis（boss 为 null 时跳过入队，便于纯库测试）。
import type { NormalizedOpportunity } from '@os/shared';

import { AppError } from '../../errors';
import type { Opportunity } from '../../generated/client';
import { appendEvent as defaultAppendEvent } from '../../events/outbox';
import { enqueue } from '../../queue';
import { contentHash } from '../content-hash';
import { fingerprint } from '../fingerprint';
import { prefilter } from '../prefilter';
import { readSettings } from '../settings';
import type { DomainCtx } from './ctx';

const MANUAL_SOURCE_CODE = 'manual';

export interface CreateManualOptions {
  /** API 显式指定是否立即分析；缺省沿用偏好 autoAnalyze（07 §3.1） */
  readonly analyze?: boolean;
}

export async function createManualOpportunity(
  ctx: DomainCtx,
  input: NormalizedOpportunity,
  options?: CreateManualOptions,
): Promise<Opportunity> {
  const appendEvent = ctx.appendEvent ?? defaultAppendEvent;
  const { preference } = await readSettings(ctx.db);
  const now = ctx.now();
  const { excludedReason } = prefilter(input, preference, now);

  const source = await ctx.db.source.findUnique({ where: { code: MANUAL_SOURCE_CODE } });
  if (source === null) {
    throw new AppError('SOURCE_NOT_FOUND', `来源不存在：${MANUAL_SOURCE_CODE}`, { httpStatus: 500 });
  }

  // options.analyze 优先于偏好：API 显式 analyze=false 强制 none，true 强制 queued
  const analyze = options?.analyze ?? preference.autoAnalyze;
  const analysisStatus = excludedReason !== null
    ? 'skipped'
    : analyze
      ? ('queued' as const)
      : ('none' as const);

  const created = await ctx.db.$transaction(async (tx) => {
    const opportunity = await tx.opportunity.create({
      data: {
        sourceId: source.id,
        sourceExternalId: input.externalId,
        sourceUrl: input.sourceUrl,
        fingerprint: fingerprint(input.title, input.description),
        contentHash: contentHash(input),
        title: input.title,
        description: input.description,
        detailText: input.detailText,
        budgetMinCents: input.budgetMinCents,
        budgetMaxCents: input.budgetMaxCents,
        budgetText: input.budgetText,
        durationDays: input.durationDays,
        publishedAt: input.publishedAt,
        deadlineAt: input.deadlineAt,
        tags: input.tags,
        analysisStatus,
        prefilterReason: excludedReason,
      },
    });
    if (excludedReason === null) {
      await appendEvent(tx, 'opportunity.created', opportunity.id, {
        opportunityId: opportunity.id,
        sourceCode: MANUAL_SOURCE_CODE,
        title: input.title,
        budgetText: input.budgetText,
        url: input.sourceUrl,
      });
    }
    return opportunity;
  });

  if (analysisStatus === 'queued' && ctx.boss !== null) {
    await enqueue(ctx.boss, 'analysis', { opportunityId: created.id });
  }
  return created;
}
