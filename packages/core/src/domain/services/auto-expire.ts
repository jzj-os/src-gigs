// 03-domain.md §1.4 + §6：自动过期与 opportunity.expiring 事件。
// 由 maintenance hourly 调用；状态变更与 decision 只发生在领域服务（03 §开头约定）。

import type { OpportunityStatus } from '../../generated/client';
import { appendEvent } from '../../events/outbox';
import { readSettings } from '../settings';
import type { DomainCtx } from './ctx';

// 03 §1.1：new、following、watching 视为活跃（可被自动过期）
const ACTIVE_STATUSES: readonly OpportunityStatus[] = ['new', 'following', 'watching'];

// 03 §6：opportunity.expiring —— 24 小时内截止
const EXPIRING_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface ExpiringEventData {
  readonly opportunityId: string;
  readonly title: string;
  readonly deadlineAt: string;
  readonly score: number | null;
}

/**
 * 截止时间已过且状态活跃的商机转为 expired，写 system 决策（reason=deadline_passed）。
 * 返回处理的商机数。
 */
export async function expireOverdueOpportunities(ctx: DomainCtx): Promise<number> {
  const overdue = await ctx.db.opportunity.findMany({
    where: {
      status: { in: [...ACTIVE_STATUSES] },
      deadlineAt: { lt: ctx.now() },
    },
    select: { id: true, status: true },
  });
  let count = 0;
  for (const row of overdue) {
    await ctx.db.$transaction(async (tx) => {
      await tx.opportunity.update({
        where: { id: row.id },
        data: { status: 'expired' },
      });
      await tx.decision.create({
        data: {
          opportunityId: row.id,
          fromStatus: row.status,
          toStatus: 'expired',
          reason: 'deadline_passed',
          actor: ctx.actor,
          createdAt: ctx.now(),
        },
      });
    });
    count += 1;
  }
  return count;
}

/**
 * 24 小时内截止、状态活跃、最新分达到阈值的商机写 opportunity.expiring 事件，
 * 每个商机最多一次（按 outbox 同 eventType+entityId 查询）。
 */
export async function appendExpiringEvents(ctx: DomainCtx): Promise<number> {
  const { preference } = await readSettings(ctx.db);
  const now = ctx.now();
  const windowEnd = new Date(now.getTime() + EXPIRING_WINDOW_MS);
  const candidates = await ctx.db.opportunity.findMany({
    where: {
      status: { in: [...ACTIVE_STATUSES] },
      deadlineAt: { gte: now, lt: windowEnd },
      latestScore: { gte: preference.qualifiedThreshold },
    },
    select: { id: true, title: true, deadlineAt: true, latestScore: true },
  });
  let count = 0;
  for (const row of candidates) {
    if (await hasExpiringEvent(ctx.db, row.id)) {
      continue;
    }
    await appendEvent(ctx.db, 'opportunity.expiring', row.id, {
      opportunityId: row.id,
      title: row.title,
      deadlineAt: row.deadlineAt?.toISOString() ?? null,
      score: row.latestScore,
    });
    count += 1;
  }
  return count;
}

async function hasExpiringEvent(db: DomainCtx['db'], entityId: string): Promise<boolean> {
  const found = await db.outboxEvent.findFirst({
    where: { eventType: 'opportunity.expiring', entityId },
    select: { id: true },
  });
  return found !== null;
}
