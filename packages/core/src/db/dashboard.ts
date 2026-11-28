import type { OpportunityStatus, SessionStatus } from '../generated/enums';
import type { Db } from './client';

// 07-api.md §3.3：Dashboard counts、alerts、sources 与当日 LLM 花费。

// worker 心跳超过 2 分钟视为未运行（07 §3.3）
export const WORKER_DOWN_AFTER_MS = 2 * 60 * 1000;

export interface PausedSource {
  readonly code: string;
  readonly name: string;
  readonly pausedReason: string;
}

export interface DashboardAlertsResult {
  readonly workerDown: boolean;
  readonly pausedSources: readonly PausedSource[];
}

export interface DashboardSource {
  readonly code: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly sessionStatus: SessionStatus;
  readonly pausedReason: string | null;
  readonly lastCollectedAt: Date | null;
}

export interface DashboardCountsQuery {
  readonly now: Date;
  /** 偏好中的达标分数线（03 §5.2：分数 ≥ qualifiedThreshold 记为达标） */
  readonly qualifiedThreshold: number;
  /** config.llm.dailyBudgetUsd */
  readonly llmBudgetUsd: number;
}

export interface DashboardCountsResult {
  readonly counts: {
    readonly todayNew: number;
    readonly pendingAnalysis: number;
    readonly needsReview: number;
    readonly qualified: number;
    readonly following: number;
    readonly expiringSoon: number;
  };
  readonly llmCostTodayUsd: number;
  readonly llmBudgetUsd: number;
}

/** 当日零点按 Asia/Shanghai（UTC+8）计算，与 maintenance 定时任务的业务时区一致 */
export function startOfChinaDay(now: Date): Date {
  const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000;
  const shifted = now.getTime() + CHINA_OFFSET_MS;
  return new Date(
    Math.floor(shifted / (24 * 60 * 60 * 1000)) * (24 * 60 * 60 * 1000) - CHINA_OFFSET_MS,
  );
}

export async function getDashboardCounts(
  db: Db,
  query: DashboardCountsQuery,
): Promise<DashboardCountsResult> {
  const dayStart = startOfChinaDay(query.now);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  const expiringEnd = new Date(query.now.getTime() + 24 * 60 * 60 * 1000);
  const activeStatuses: OpportunityStatus[] = ['new', 'following', 'watching'];

  const [todayNew, pendingAnalysis, needsReview, qualified, following, expiringSoon, costRows] =
    await Promise.all([
      db.opportunity.count({ where: { createdAt: { gte: dayStart, lt: dayEnd } } }),
      db.opportunity.count({ where: { analysisStatus: { in: ['queued', 'running'] } } }),
      db.opportunity.count({ where: { analysisStatus: 'needs_review' } }),
      db.opportunity.count({ where: { latestScore: { gte: query.qualifiedThreshold } } }),
      db.opportunity.count({ where: { status: 'following' } }),
      // 与 opportunity.expiring 事件口径一致：24 小时内截止且仍在跟进中（03 §6）
      db.opportunity.count({
        where: {
          status: { in: activeStatuses },
          deadlineAt: { gte: query.now, lt: expiringEnd },
        },
      }),
      db.analysis.aggregate({
        _sum: { costUsd: true },
        where: { createdAt: { gte: dayStart, lt: dayEnd } },
      }),
    ]);

  return {
    counts: { todayNew, pendingAnalysis, needsReview, qualified, following, expiringSoon },
    llmCostTodayUsd: costRows._sum.costUsd ?? 0,
    llmBudgetUsd: query.llmBudgetUsd,
  };
}

/** worker 未运行判断 + 被暂停的来源列表（07 §3.3 alerts） */
export async function getDashboardAlerts(
  db: Db,
  query: { readonly now: Date; readonly workerDownAfterMs?: number },
): Promise<DashboardAlertsResult> {
  const threshold = query.workerDownAfterMs ?? WORKER_DOWN_AFTER_MS;
  const [heartbeat, pausedRows] = await Promise.all([
    db.workerHeartbeat.findUnique({ where: { id: 'worker' }, select: { beatAt: true } }),
    db.source.findMany({
      where: { pausedReason: { not: null } },
      select: { code: true, name: true, pausedReason: true },
      orderBy: { code: 'asc' },
    }),
  ]);
  const beatAt = heartbeat?.beatAt ?? null;
  const pausedSources = pausedRows.flatMap((row) =>
    row.pausedReason === null
      ? []
      : [{ code: row.code, name: row.name, pausedReason: row.pausedReason }],
  );
  return {
    workerDown: beatAt === null || query.now.getTime() - beatAt.getTime() > threshold,
    pausedSources,
  };
}

/** 来源状态卡数据（07 §3.3 sources） */
export async function getDashboardSources(db: Db): Promise<readonly DashboardSource[]> {
  return db.source.findMany({
    select: {
      code: true,
      name: true,
      enabled: true,
      sessionStatus: true,
      pausedReason: true,
      lastCollectedAt: true,
    },
    orderBy: { code: 'asc' },
  });
}
