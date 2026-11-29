import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SourceConfigSchema } from '@os/shared';

import { createDomainHarness, makeOpportunityInput, type DomainHarness } from '../testing';
import { changeStatus } from '../domain/services/change-status';
import { upsertExecution } from '../domain/services/upsert-execution';

import { getAnalytics } from './analytics';

// 07-api.md §3.3 / 04-scoring.md §8：getAnalytics 的查询行为。
// 纯汇总口径见 analytics.test.ts；这里测时间窗口、估算工时取接单前最近一次 Score。

const NOW = new Date('2026-11-29T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function economics(humanHours: number): {
  currency: 'CNY';
  humanHours: number;
  externalCostCents: number;
  feeRate: number;
  revenueBasisCents: null;
  revenueBasisSource: null;
  netIncomeCents: null;
  hourlyNetCents: null;
  assumptions: string[];
  flags: string[];
} {
  return {
    currency: 'CNY',
    humanHours,
    externalCostCents: 0,
    feeRate: 0,
    revenueBasisCents: null,
    revenueBasisSource: null,
    netIncomeCents: null,
    hourlyNetCents: null,
    assumptions: [],
    flags: [],
  };
}

describe('getAnalytics（集成）', () => {
  let harness: DomainHarness;
  let sourceId: string;
  let ctx: Parameters<typeof changeStatus>[0];

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    sourceId = await harness.db.source
      .create({ data: { code: 'manual', name: '手动录入', config: SourceConfigSchema.parse({}) } })
      .then((row) => row.id);
    ctx = { db: harness.db, boss: null, actor: 'user', now: () => NOW };
  });

  afterEach(async () => {
    await harness.close();
  });

  async function seedScoredOpportunity(input: {
    createdAt: Date;
    category?: 'development' | 'automation' | 'other' | 'unknown';
    humanHours?: number;
    laterHumanHours?: number;
  }): Promise<string> {
    const opportunity = await harness.db.opportunity.create({
      data: {
        ...makeOpportunityInput(sourceId),
        category: input.category ?? 'development',
        createdAt: input.createdAt,
      },
    });
    await harness.db.analysis.create({
      data: {
        opportunityId: opportunity.id,
        type: 'project',
        status: 'succeeded',
        userPrompt: 'p',
        modelId: 'fake-model',
        skillVersion: 'project-scout@1.0.0',
        promptHash: 'x'.repeat(12),
        result: {},
      },
    });
    await harness.db.opportunity.update({
      where: { id: opportunity.id },
      data: { analysisStatus: 'done' },
    });
    // 接单前的评分
    await harness.db.score.create({
      data: {
        analysisId: (
          await harness.db.analysis.findFirstOrThrow({ where: { opportunityId: opportunity.id } })
        ).id,
        totalScore: 80,
        confidence: 0.8,
        recommendation: 'yes',
        breakdown: {},
        economics: economics(input.humanHours ?? 28),
        inputSnapshot: {},
        scoringVersion: 'scoring@1',
        createdAt: new Date(input.createdAt.getTime() + DAY_MS),
      },
    });
    if (input.laterHumanHours !== undefined) {
      // 接单之后才产生的评分，不应参与估算工时
      await harness.db.score.create({
        data: {
          analysisId: (
            await harness.db.analysis.findFirstOrThrow({ where: { opportunityId: opportunity.id } })
          ).id,
          totalScore: 80,
          confidence: 0.8,
          recommendation: 'yes',
          breakdown: {},
          economics: economics(input.laterHumanHours),
          inputSnapshot: {},
          scoringVersion: 'scoring@1',
          createdAt: new Date(NOW.getTime() + DAY_MS),
        },
      });
    }
    return opportunity.id;
  }

  it('按时间窗口过滤商机并计算全部指标', async () => {
    const inWindow = await seedScoredOpportunity({
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      humanHours: 28,
    });
    await changeStatus(ctx, inWindow, 'accepted');
    await upsertExecution(ctx, inWindow, { contractCents: 800000, actualHours: 14 });

    // 窗口外的已接单商机不参与统计
    const outOfWindow = await seedScoredOpportunity({
      createdAt: new Date(NOW.getTime() - 40 * DAY_MS),
      humanHours: 10,
    });
    await changeStatus(ctx, outOfWindow, 'accepted');
    await upsertExecution(ctx, outOfWindow, { contractCents: 500000, actualHours: 100 });

    const result = await getAnalytics(harness.db, { now: NOW, timeRangeDays: 30 });

    expect(result.totals.analyzedCount).toBe(1);
    expect(result.totals.acceptedCount).toBe(1);
    expect(result.totals.conversionRate).toBe(1);
    expect(result.totals.totalContractCents).toBe(800000);
    expect(result.totals.totalActualHours).toBe(14);
    expect(result.totals.avgActualHourlyCents).toBeCloseTo(800000 / 14, 6);
    expect(result.totals.avgHoursDeviation).toBeCloseTo(-0.5, 6);
  });

  it('估算工时取接单前最近一次 Score，接单后的评分不参与', async () => {
    const id = await seedScoredOpportunity({
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      humanHours: 28,
      laterHumanHours: 99,
    });
    await changeStatus(ctx, id, 'accepted');
    await upsertExecution(ctx, id, { contractCents: 800000, actualHours: 14 });

    const result = await getAnalytics(harness.db, { now: NOW, timeRangeDays: 30 });
    expect(result.totals.avgHoursDeviation).toBeCloseTo((14 - 28) / 28, 6);
  });

  it('无执行记录或未接单的商机只计入已分析数', async () => {
    await seedScoredOpportunity({ createdAt: new Date(NOW.getTime() - 10 * DAY_MS) });
    const accepted = await seedScoredOpportunity({
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
    });
    await changeStatus(ctx, accepted, 'accepted');

    const result = await getAnalytics(harness.db, { now: NOW, timeRangeDays: 30 });
    expect(result.totals.analyzedCount).toBe(2);
    expect(result.totals.acceptedCount).toBe(1);
    expect(result.totals.conversionRate).toBeCloseTo(0.5, 6);
    expect(result.totals.totalContractCents).toBe(0);
    expect(result.totals.totalActualHours).toBeNull();
    expect(result.totals.avgActualHourlyCents).toBeNull();
    expect(result.totals.avgHoursDeviation).toBeNull();
  });

  it('按分类分组统计', async () => {
    const dev = await seedScoredOpportunity({
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      humanHours: 28,
    });
    await changeStatus(ctx, dev, 'accepted');
    await upsertExecution(ctx, dev, { contractCents: 800000, actualHours: 14 });
    await seedScoredOpportunity({
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      category: 'automation',
    });

    const result = await getAnalytics(harness.db, { now: NOW, timeRangeDays: 30 });
    const devRow = result.byCategory.find((r) => r.category === 'development');
    const autoRow = result.byCategory.find((r) => r.category === 'automation');
    expect(devRow?.acceptedCount).toBe(1);
    expect(devRow?.totalContractCents).toBe(800000);
    expect(autoRow?.analyzedCount).toBe(1);
    expect(autoRow?.acceptedCount).toBe(0);
  });
});
