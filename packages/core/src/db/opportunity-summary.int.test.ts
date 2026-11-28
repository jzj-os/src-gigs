import { beforeEach, afterEach, describe, expect, it } from 'vitest';

import { SourceConfigSchema } from '@os/shared';

import { createDomainHarness, type DomainHarness } from '../testing/domain-harness';
import { makeOpportunityInput } from '../testing/factories';

import { getOpportunitySummary } from './opportunity-summary';

// 07-api.md §3.5：集成摘要视图。
// id, title, sourceCode, sourceUrl, category, status, budgetText, deadlineAt,
// score, recommendation, summary, hourlyCents, recommendedPriceCents,
// topRisks（前 3 条）, customerQuestions（前 5 条）。不含完整描述。

const NOW = new Date('2026-11-29T12:00:00.000Z');

describe('getOpportunitySummary（集成）', () => {
  let harness: DomainHarness;
  let sourceId: string;

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    sourceId = await harness.db.source
      .create({
        data: { code: 'manual', name: '手动录入', config: SourceConfigSchema.parse({}) },
      })
      .then((row) => row.id);
  });

  afterEach(async () => {
    await harness.close();
  });

  async function seedWithScore(input: {
    status?: 'new' | 'following' | 'watching';
    budgetText?: string | null;
    deadlineAt?: Date | null;
    totalScore?: number;
    recommendation?: 'strong_yes' | 'yes' | 'maybe' | 'no';
    hourlyCents?: number | null;
    analysisType?: 'project' | 'automation';
    result: Record<string, unknown>;
    economics?: Record<string, unknown>;
  }): Promise<string> {
    const opportunity = await harness.db.opportunity.create({
      data: {
        ...makeOpportunityInput(sourceId),
        status: input.status ?? 'new',
        budgetText: input.budgetText ?? null,
        deadlineAt: input.deadlineAt ?? null,
        latestScore: input.totalScore ?? null,
        latestRecommendation: input.recommendation ?? null,
        latestHourlyCents: input.hourlyCents ?? null,
      },
    });
    const analysis = await harness.db.analysis.create({
      data: {
        opportunityId: opportunity.id,
        type: input.analysisType ?? 'project',
        status: 'succeeded',
        userPrompt: 'p',
        modelId: 'fake-model',
        skillVersion: 'project-scout@1.0.0',
        promptHash: 'x'.repeat(12),
        result: input.result as object,
      },
    });
    const score = await harness.db.score.create({
      data: {
        analysisId: analysis.id,
        totalScore: input.totalScore ?? 0,
        confidence: 0.8,
        recommendation: input.recommendation ?? 'maybe',
        breakdown: {},
        economics: (input.economics ?? {}) as object,
        inputSnapshot: {},
        scoringVersion: 'scoring@1',
      },
    });
    await harness.db.opportunity.update({
      where: { id: opportunity.id },
      data: { latestScoreId: score.id },
    });
    return opportunity.id;
  }

  const projectResult = {
    summary: '物流跟踪系统开发',
    risks: [
      { type: 'scope', severity: 'high', description: 'r1' },
      { type: 'acceptance', severity: 'medium', description: 'r2' },
      { type: 'schedule', severity: 'low', description: 'r3' },
      { type: 'payment', severity: 'low', description: 'r4' },
    ],
    customerQuestions: ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'],
  };

  it('返回摘要视图全部字段，risks 前 3 条、questions 前 5 条', async () => {
    const id = await seedWithScore({
      status: 'following',
      budgetText: '5000-10000',
      deadlineAt: NOW,
      totalScore: 82,
      recommendation: 'yes',
      hourlyCents: 45000,
      result: projectResult,
      economics: {
        currency: 'CNY',
        humanHours: 50,
        externalCostCents: 0,
        feeRate: 0.1,
        revenueBasisCents: null,
        revenueBasisSource: null,
        netIncomeCents: null,
        hourlyNetCents: null,
        price: { floorCents: 400000, recommendedCents: 600000, highCents: 800000 },
        assumptions: [],
        flags: [],
      },
    });

    const summary = await getOpportunitySummary(harness.db, id);

    expect(summary).not.toBeNull();
    expect(summary?.id).toBe(id);
    expect(summary?.title).toContain('测试商机');
    expect(summary?.sourceCode).toBe('manual');
    expect(summary?.category).toBe('unknown');
    expect(summary?.status).toBe('following');
    expect(summary?.budgetText).toBe('5000-10000');
    expect(summary?.deadlineAt).toEqual(NOW);
    expect(summary?.score).toBe(82);
    expect(summary?.recommendation).toBe('yes');
    expect(summary?.summary).toBe('物流跟踪系统开发');
    expect(summary?.hourlyCents).toBe(45000);
    expect(summary?.recommendedPriceCents).toBe(600000);
    expect(summary?.topRisks).toHaveLength(3);
    expect(summary?.topRisks?.map((r) => r.description)).toEqual(['r1', 'r2', 'r3']);
    expect(summary?.customerQuestions).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
  });

  it('不含商机完整描述与详情正文', async () => {
    const opportunity = await harness.db.opportunity.create({
      data: {
        ...makeOpportunityInput(sourceId),
        description: 'SECRET-DESCRIPTION-MARKER 需求全文在这里',
        detailText: 'SECRET-DETAIL-MARKER 详情正文在这里',
      },
    });

    const summary = await getOpportunitySummary(harness.db, opportunity.id);

    expect(summary).not.toBeNull();
    const text = JSON.stringify(summary);
    expect(text).not.toContain('SECRET-DESCRIPTION-MARKER');
    expect(text).not.toContain('SECRET-DETAIL-MARKER');
  });

  it('automation 分析同样返回 summary/risks/questions', async () => {
    const id = await seedWithScore({
      analysisType: 'automation',
      result: {
        summary: '发票自动化处理',
        risks: [{ type: 'compliance', severity: 'medium', description: 'ar1' }],
        customerQuestions: ['aq1'],
      },
    });

    const summary = await getOpportunitySummary(harness.db, id);

    expect(summary?.summary).toBe('发票自动化处理');
    expect(summary?.topRisks).toHaveLength(1);
    expect(summary?.customerQuestions).toEqual(['aq1']);
  });

  it('无分析结果时 summary/topRisks/customerQuestions/recommendedPriceCents 为 null', async () => {
    const opportunity = await harness.db.opportunity.create({
      data: makeOpportunityInput(sourceId),
    });

    const summary = await getOpportunitySummary(harness.db, opportunity.id);

    expect(summary).not.toBeNull();
    expect(summary?.summary).toBeNull();
    expect(summary?.topRisks).toBeNull();
    expect(summary?.customerQuestions).toBeNull();
    expect(summary?.recommendedPriceCents).toBeNull();
    expect(summary?.score).toBeNull();
  });

  it('不存在时返回 null', async () => {
    expect(
      await getOpportunitySummary(harness.db, '00000000-0000-4000-8000-0000000000ff'),
    ).toBeNull();
  });
});
