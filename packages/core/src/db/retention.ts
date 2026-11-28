import { Prisma } from '../generated/client';
import type { Db } from './client';

// 02-data-model.md §5：数据保留（maintenance daily）。
// opportunities.rejected/expired 的正文与原始载荷超期置空；outbox 终态事件 30 天后删除。

const EVENT_RETENTION_DAYS = 30;

const CLEARABLE_STATUSES = ['rejected', 'expired'] as const;
const REMOVABLE_EVENT_STATUSES = ['sent', 'skipped', 'dead'] as const;

export interface RetentionInput {
  readonly now: Date;
  /** config.rawRetentionDays（RAW_RETENTION_DAYS） */
  readonly rawRetentionDays: number;
}

export interface RetentionResult {
  readonly opportunitiesCleared: number;
  readonly eventsDeleted: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function applyDataRetention(db: Db, input: RetentionInput): Promise<RetentionResult> {
  const rawCutoff = new Date(input.now.getTime() - input.rawRetentionDays * DAY_MS);
  const eventCutoff = new Date(input.now.getTime() - EVENT_RETENTION_DAYS * DAY_MS);

  const cleared = await db.opportunity.updateMany({
    where: { status: { in: [...CLEARABLE_STATUSES] }, updatedAt: { lt: rawCutoff } },
    data: { detailText: null, rawPayload: Prisma.DbNull },
  });
  const deleted = await db.outboxEvent.deleteMany({
    where: { status: { in: [...REMOVABLE_EVENT_STATUSES] }, occurredAt: { lt: eventCutoff } },
  });
  return { opportunitiesCleared: cleared.count, eventsDeleted: deleted.count };
}
