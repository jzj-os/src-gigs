import type { OpportunityStatus } from '../generated/enums';
import type { Db } from './client';

// 07-api.md §3.3：Dashboard counts 与当日 LLM 花费（alerts/sources/top 由 T-15 补齐）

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
  return new Date(Math.floor(shifted / (24 * 60 * 60 * 1000)) * (24 * 60 * 60 * 1000) - CHINA_OFFSET_MS);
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
