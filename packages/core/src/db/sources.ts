import type { SessionStatus, TaskStatus } from '../generated/enums';
import type { Db } from './client';

// 07-api.md §3.2 / 08-web.md §3.5：来源列表（含最近 N 次采集任务）与部分更新。

export const RECENT_TASKS_PER_SOURCE = 5;

export interface RecentCollectionTask {
  readonly id: string;
  readonly trigger: string;
  readonly status: TaskStatus;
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

export interface SourceWithTasks {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly scheduleEnabled: boolean;
  readonly sessionStatus: SessionStatus;
  readonly pausedReason: string | null;
  readonly consecutiveFailures: number;
  readonly lastCollectedAt: Date | null;
  readonly config: unknown;
  readonly recentTasks: readonly RecentCollectionTask[];
}

export async function listSourcesWithTasks(db: Db): Promise<readonly SourceWithTasks[]> {
  const sources = await db.source.findMany({ orderBy: { code: 'asc' } });
  // 来源数量很小（个位数），逐来源取最近 N 次任务
  const withTasks = await Promise.all(
    sources.map(async (source) => {
      const tasks = await db.collectionTask.findMany({
        where: { sourceId: source.id },
        orderBy: { startedAt: 'desc' },
        take: RECENT_TASKS_PER_SOURCE,
      });
      return toSourceWithTasks(source, tasks.map(toRecentTask));
    }),
  );
  return withTasks;
}

function toSourceWithTasks(
  source: {
    id: string;
    code: string;
    name: string;
    enabled: boolean;
    scheduleEnabled: boolean;
    sessionStatus: SessionStatus;
    pausedReason: string | null;
    consecutiveFailures: number;
    lastCollectedAt: Date | null;
    config: unknown;
  },
  recentTasks: readonly RecentCollectionTask[],
): SourceWithTasks {
  return {
    id: source.id,
    code: source.code,
    name: source.name,
    enabled: source.enabled,
    scheduleEnabled: source.scheduleEnabled,
    sessionStatus: source.sessionStatus,
    pausedReason: source.pausedReason,
    consecutiveFailures: source.consecutiveFailures,
    lastCollectedAt: source.lastCollectedAt,
    config: source.config,
    recentTasks,
  };
}

// PATCH /sources/:code：只更新显式传入的字段
export interface SourcePatch {
  readonly enabled?: boolean;
  readonly scheduleEnabled?: boolean;
  readonly config?: unknown;
}

export async function updateSourceFields(db: Db, code: string, patch: SourcePatch) {
  const data: Record<string, unknown> = {};
  if (patch.enabled !== undefined) data.enabled = patch.enabled;
  if (patch.scheduleEnabled !== undefined) data.scheduleEnabled = patch.scheduleEnabled;
  if (patch.config !== undefined) data.config = patch.config;
  return db.source.update({ where: { code }, data });
}

function toRecentTask(task: {
  id: string;
  trigger: string;
  status: TaskStatus;
  itemsFound: number;
  itemsCreated: number;
  itemsUpdated: number;
  itemsSkipped: number;
  detailFailed: number;
  pagesVisited: number;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}): RecentCollectionTask {
  return {
    id: task.id,
    trigger: task.trigger,
    status: task.status,
    itemsFound: task.itemsFound,
    itemsCreated: task.itemsCreated,
    itemsUpdated: task.itemsUpdated,
    itemsSkipped: task.itemsSkipped,
    detailFailed: task.detailFailed,
    pagesVisited: task.pagesVisited,
    errorCode: task.errorCode,
    errorMessage: task.errorMessage,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
  };
}
