import type { AnalysisStatus, Category, OpportunityStatus } from '../generated/enums';
import { computeActual } from '../scoring/actual';
import type { Db } from './client';
import { estimatedHumanHoursBeforeAccept } from './opportunity-detail';

// 04-scoring.md §8 / 07-api.md §3.3：收益统计（GET /analytics）。
// 转化率 =（accepted+completed）/ 已分析数；实际收益口径见 scoring/actual.ts。

export interface AnalyticsExecution {
  readonly contractCents: number | null;
  readonly platformFeeCents: number;
  readonly toolCostCents: number;
  readonly otherCostCents: number;
  readonly actualHours: number | null;
}

export interface AnalyticsOpportunityRow {
  readonly category: Category;
  readonly status: OpportunityStatus;
  readonly analysisStatus: AnalysisStatus;
  readonly execution: AnalyticsExecution | null;
  /** 接单前最近一次 Score 的 economics.humanHours（04 §8） */
  readonly estimatedHumanHours: number | null;
}

export interface AnalyticsMetrics {
  readonly analyzedCount: number;
  readonly acceptedCount: number;
  readonly conversionRate: number | null;
  readonly totalContractCents: number;
  readonly totalActualHours: number | null;
  readonly avgActualHourlyCents: number | null;
  readonly avgHoursDeviation: number | null;
}

export interface AnalyticsResult {
  readonly totals: AnalyticsMetrics;
  readonly byCategory: readonly (AnalyticsMetrics & { readonly category: Category })[];
}

const ACCEPTED_STATUSES: readonly OpportunityStatus[] = ['accepted', 'completed'];

function average(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length;
}

function metricsFor(rows: readonly AnalyticsOpportunityRow[]): AnalyticsMetrics {
  const analyzedCount = rows.filter((r) => r.analysisStatus === 'done').length;
  const acceptedRows = rows.filter((r) => ACCEPTED_STATUSES.includes(r.status));
  const actuals = acceptedRows.flatMap((r) =>
    r.execution === null ? [] : [computeActual(r.execution, r.estimatedHumanHours)],
  );
  const hourlyValues = actuals.flatMap((a) =>
    a.actualHourlyCents === null ? [] : [a.actualHourlyCents],
  );
  const deviationValues = actuals.flatMap((a) =>
    a.hoursDeviation === null ? [] : [a.hoursDeviation],
  );
  const totalContractCents = acceptedRows.reduce(
    (sum, r) => sum + (r.execution?.contractCents ?? 0),
    0,
  );
  const hoursValues = acceptedRows.flatMap((r) =>
    r.execution?.actualHours == null ? [] : [r.execution.actualHours],
  );
  return {
    analyzedCount,
    acceptedCount: acceptedRows.length,
    conversionRate: analyzedCount === 0 ? null : acceptedRows.length / analyzedCount,
    totalContractCents,
    totalActualHours: hoursValues.length === 0 ? null : hoursValues.reduce((s, h) => s + h, 0),
    avgActualHourlyCents: average(hourlyValues),
    avgHoursDeviation: average(deviationValues),
  };
}

export function summarizeAnalytics(rows: readonly AnalyticsOpportunityRow[]): AnalyticsResult {
  const byCategory = [...new Set(rows.map((r) => r.category))].map((category) => ({
    category,
    ...metricsFor(rows.filter((r) => r.category === category)),
  }));
  return { totals: metricsFor(rows), byCategory };
}

export async function getAnalytics(
  db: Db,
  query: { readonly now: Date; readonly timeRangeDays: number },
): Promise<AnalyticsResult> {
  const windowStart = new Date(query.now.getTime() - query.timeRangeDays * DAY_MS);
  const opportunities = await db.opportunity.findMany({
    where: {
      createdAt: { gte: windowStart, lt: query.now },
      OR: [{ analysisStatus: 'done' }, { status: { in: [...ACCEPTED_STATUSES] } }],
    },
    select: {
      id: true,
      category: true,
      status: true,
      analysisStatus: true,
      execution: {
        select: {
          contractCents: true,
          platformFeeCents: true,
          toolCostCents: true,
          otherCostCents: true,
          actualHours: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  const rows = await Promise.all(
    opportunities.map(async (opp) => ({
      category: opp.category,
      status: opp.status,
      analysisStatus: opp.analysisStatus,
      execution: opp.execution,
      estimatedHumanHours: await estimatedHumanHoursBeforeAccept(db, opp.id),
    })),
  );
  return summarizeAnalytics(rows);
}

const DAY_MS = 24 * 60 * 60 * 1000;
