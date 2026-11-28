import { AppError } from '../errors';
import type { Db } from './client';

// 07-api.md §3.3：任务中心查询（collection_tasks、analyses、outbox_events）
// 与 dead 事件重试。设计未覆盖：分页大小固定为 20，不作为查询参数。

export const TASK_LIST_PAGE_SIZE = 20;

export interface CollectionTaskListItem {
  readonly id: string;
  readonly sourceCode: string;
  readonly sourceName: string;
  readonly trigger: string;
  readonly status: string;
  readonly itemsFound: number;
  readonly itemsCreated: number;
  readonly itemsUpdated: number;
  readonly itemsSkipped: number;
  readonly detailFailed: number;
  readonly pagesVisited: number;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly startedAt: Date;
  readonly finishedAt: Date | null;
}

export interface AnalysisListItem {
  readonly id: string;
  readonly opportunityId: string;
  readonly opportunityTitle: string;
  readonly type: string;
  readonly status: string;
  readonly attempts: number;
  readonly costUsd: number | null;
  readonly durationMs: number | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: Date;
}

export interface OutboxEventListItem {
  readonly id: string;
  readonly eventType: string;
  readonly opportunityId: string | null;
  readonly opportunityTitle: string | null;
  readonly status: string;
  readonly attempts: number;
  readonly nextRetryAt: Date | null;
  readonly lastError: string | null;
  readonly occurredAt: Date;
}

export interface ListCollectionTasksQuery {
  readonly sourceCode?: string;
  readonly status?: string;
  readonly page: number;
}

export async function listCollectionTasks(
  db: Db,
  query: ListCollectionTasksQuery,
): Promise<{ readonly items: readonly CollectionTaskListItem[]; readonly total: number }> {
  const where = {
    ...(query.sourceCode !== undefined ? { source: { code: query.sourceCode } } : {}),
    ...(query.status !== undefined ? { status: query.status as never } : {}),
  };
  const [rows, total] = await Promise.all([
    db.collectionTask.findMany({
      where,
      orderBy: { startedAt: 'desc' },
      take: TASK_LIST_PAGE_SIZE,
      skip: (query.page - 1) * TASK_LIST_PAGE_SIZE,
      include: { source: { select: { code: true, name: true } } },
    }),
    db.collectionTask.count({ where }),
  ]);
  return {
    items: rows.map((row) => ({
      id: row.id,
      sourceCode: row.source.code,
      sourceName: row.source.name,
      trigger: row.trigger,
      status: row.status,
      itemsFound: row.itemsFound,
      itemsCreated: row.itemsCreated,
      itemsUpdated: row.itemsUpdated,
      itemsSkipped: row.itemsSkipped,
      detailFailed: row.detailFailed,
      pagesVisited: row.pagesVisited,
      errorCode: row.errorCode,
      errorMessage: row.errorMessage,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
    })),
    total,
  };
}

export interface ListAnalysesQuery {
  readonly status?: string;
  readonly page: number;
}

export async function listAnalyses(
  db: Db,
  query: ListAnalysesQuery,
): Promise<{ readonly items: readonly AnalysisListItem[]; readonly total: number }> {
  const where = query.status !== undefined ? { status: query.status as never } : {};
  const [rows, total] = await Promise.all([
    db.analysis.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: TASK_LIST_PAGE_SIZE,
      skip: (query.page - 1) * TASK_LIST_PAGE_SIZE,
      include: { opportunity: { select: { id: true, title: true } } },
    }),
    db.analysis.count({ where }),
  ]);
  return {
    items: rows.map((row) => ({
      id: row.id,
      opportunityId: row.opportunity.id,
      opportunityTitle: row.opportunity.title,
      type: row.type,
      status: row.status,
      attempts: row.attempts,
      costUsd: row.costUsd,
      durationMs: row.durationMs,
      errorCode: row.errorCode,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt,
    })),
    total,
  };
}

export interface ListOutboxEventsQuery {
  readonly status?: string;
  readonly page: number;
}

export async function listOutboxEvents(
  db: Db,
  query: ListOutboxEventsQuery,
): Promise<{ readonly items: readonly OutboxEventListItem[]; readonly total: number }> {
  const where = query.status !== undefined ? { status: query.status as never } : {};
  const [rows, total] = await Promise.all([
    db.outboxEvent.findMany({
      where,
      orderBy: { occurredAt: 'desc' },
      take: TASK_LIST_PAGE_SIZE,
      skip: (query.page - 1) * TASK_LIST_PAGE_SIZE,
    }),
    db.outboxEvent.count({ where }),
  ]);
  // "关联商机"：entityId 命中商机表时补充标题（collector.failed 等事件的
  // entityId 是来源 id，此时显示为空）
  const opportunityIds = [...new Set(rows.map((row) => row.entityId))];
  const opportunities = await db.opportunity.findMany({
    where: { id: { in: opportunityIds } },
    select: { id: true, title: true },
  });
  const titleById = new Map(opportunities.map((o) => [o.id, o.title]));
  return {
    items: rows.map((row) => {
      const title = titleById.get(row.entityId);
      return {
        id: row.id,
        eventType: row.eventType,
        opportunityId: title === undefined ? null : row.entityId,
        opportunityTitle: title ?? null,
        status: row.status,
        attempts: row.attempts,
        nextRetryAt: row.nextRetryAt,
        lastError: row.lastError,
        occurredAt: row.occurredAt,
      };
    }),
    total,
  };
}

// POST /outbox-events/:id/retry：仅 dead → pending；attempts 保持，next_retry_at 清空
export async function retryOutboxEvent(db: Db, id: string): Promise<void> {
  const event = await db.outboxEvent.findUnique({ where: { id }, select: { status: true } });
  if (event === null) {
    throw new AppError('NOT_FOUND', `事件不存在：${id}`, { httpStatus: 404 });
  }
  if (event.status !== 'dead') {
    throw new AppError('INVALID_TRANSITION', '只有 dead 状态的事件可以重试', { httpStatus: 409 });
  }
  await db.outboxEvent.update({
    where: { id },
    data: { status: 'pending', nextRetryAt: null },
  });
}
