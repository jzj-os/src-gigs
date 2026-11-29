import { describe, expect, it } from 'vitest';

import { summarizeAnalytics, type AnalyticsOpportunityRow } from './analytics';

// 04-scoring.md §8 / 07-api.md §3.3：收益统计的纯汇总。
// 时间窗口过滤在 getAnalytics（集成）里完成，这里只测行 → 指标的聚合口径。

function row(overrides: Partial<AnalyticsOpportunityRow>): AnalyticsOpportunityRow {
  return {
    category: 'development',
    status: 'new',
    analysisStatus: 'done',
    execution: null,
    estimatedHumanHours: null,
    ...overrides,
  };
}

function execution(overrides: {
  contractCents?: number | null;
  platformFeeCents?: number;
  toolCostCents?: number;
  otherCostCents?: number;
  actualHours?: number | null;
}): AnalyticsOpportunityRow['execution'] {
  return {
    contractCents: 800000,
    platformFeeCents: 0,
    toolCostCents: 0,
    otherCostCents: 0,
    actualHours: 14,
    ...overrides,
  };
}

describe('summarizeAnalytics', () => {
  // A: 已接单，有执行记录；B: 已完成，有执行记录；C: 自动化，仅已分析；
  // D: 已接单无执行记录；E: 开发，仅已分析；F: 已拒绝（只算已分析）
  const rows: readonly AnalyticsOpportunityRow[] = [
    row({ status: 'accepted', execution: execution({}), estimatedHumanHours: 28 }),
    row({
      status: 'completed',
      execution: execution({
        contractCents: 100000,
        platformFeeCents: 10000,
        toolCostCents: 5000,
        actualHours: 20,
      }),
      estimatedHumanHours: 10,
    }),
    row({ category: 'automation' }),
    row({ status: 'accepted' }),
    row({ status: 'rejected' }),
  ];

  it('空数据时 totals 全为零或 null，byCategory 为空', () => {
    expect(summarizeAnalytics([])).toEqual({
      totals: {
        analyzedCount: 0,
        acceptedCount: 0,
        conversionRate: null,
        totalContractCents: 0,
        totalActualHours: null,
        avgActualHourlyCents: null,
        avgHoursDeviation: null,
      },
      byCategory: [],
    });
  });

  it('已分析数只统计 analysisStatus=done 的商机，接单数 = accepted+completed', () => {
    const result = summarizeAnalytics(rows);
    expect(result.totals.analyzedCount).toBe(5);
    expect(result.totals.acceptedCount).toBe(3);
  });

  it('转化率 = 接单数 / 已分析数', () => {
    expect(summarizeAnalytics(rows).totals.conversionRate).toBeCloseTo(3 / 5);
  });

  it('已分析数为 0 时转化率为 null', () => {
    const result = summarizeAnalytics([row({ analysisStatus: 'failed', status: 'accepted' })]);
    expect(result.totals.conversionRate).toBeNull();
  });

  it('成交总额 = 接单商机执行记录 contractCents 之和（扣除成本前）', () => {
    // A: 800000；B: 100000；D: 无执行记录不计
    expect(summarizeAnalytics(rows).totals.totalContractCents).toBe(900000);
  });

  it('实际总工时 = 接单商机 actualHours 之和，无记录时为 null', () => {
    expect(summarizeAnalytics(rows).totals.totalActualHours).toBe(34);
    expect(
      summarizeAnalytics([row({ status: 'accepted', execution: execution({ actualHours: null }) })])
        .totals.totalActualHours,
    ).toBeNull();
  });

  it('平均实际时薪 = 各商机 actualNet/actualHours 的平均（04 §8）', () => {
    // A: (800000-0-0-0)/14 = 57142.857；B: (100000-10000-5000-0)/20 = 4250
    const expected = (800000 / 14 + 85000 / 20) / 2;
    expect(summarizeAnalytics(rows).totals.avgActualHourlyCents).toBeCloseTo(expected, 6);
  });

  it('平均工时偏差 = (actualHours - 估算工时) / 估算工时 的平均', () => {
    // A: (14-28)/28 = -0.5；B: (20-10)/10 = 1.0
    expect(summarizeAnalytics(rows).totals.avgHoursDeviation).toBeCloseTo(0.25, 6);
  });

  it('缺估算工时或实际工时的接单商机不进偏差均值', () => {
    const result = summarizeAnalytics([
      row({ status: 'accepted', execution: execution({}), estimatedHumanHours: null }),
      row({
        status: 'accepted',
        execution: execution({ actualHours: null }),
        estimatedHumanHours: 10,
      }),
    ]);
    expect(result.totals.avgHoursDeviation).toBeNull();
  });

  it('按分类分组并给出同样口径的指标', () => {
    const result = summarizeAnalytics(rows);
    const dev = result.byCategory.find((r) => r.category === 'development');
    const auto = result.byCategory.find((r) => r.category === 'automation');
    expect(dev).toEqual({
      category: 'development',
      analyzedCount: 4,
      acceptedCount: 3,
      conversionRate: 3 / 4,
      totalContractCents: 900000,
      totalActualHours: 34,
      avgActualHourlyCents: (800000 / 14 + 85000 / 20) / 2,
      avgHoursDeviation: 0.25,
    });
    expect(auto).toEqual({
      category: 'automation',
      analyzedCount: 1,
      acceptedCount: 0,
      conversionRate: 0,
      totalContractCents: 0,
      totalActualHours: null,
      avgActualHourlyCents: null,
      avgHoursDeviation: null,
    });
  });

  it('汇总不受未接单商机执行记录影响', () => {
    const result = summarizeAnalytics([
      row({ status: 'new', execution: execution({ contractCents: 999999 }) }),
    ]);
    expect(result.totals.totalContractCents).toBe(0);
    expect(result.totals.totalActualHours).toBeNull();
  });
});
