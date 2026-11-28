import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { rescoreAllScores } from './rescore-all';
import { createDomainHarness, makeOpportunityInput, type DomainHarness } from '@os/core/testing';
import { ScoringPolicySchema } from '@os/shared';

// 03-domain.md §5.3：rescore_all —— 对有 latestScoreId 的商机按当前设置重算评分，
// 插入新 Score 并更新冗余列，不发 qualified 事件。

const PROJECT_RESULT = {
  commercialValue: { level: 5, confidence: 0.8, evidence: ['预算明确'] },
  techMatch: { level: 5, confidence: 0.8, evidence: ['技术栈匹配'] },
  requirementClarity: { level: 5, confidence: 0.8, evidence: ['需求明确'] },
  deliveryRisk: { level: 5, confidence: 0.8, evidence: ['风险低'] },
  aiCoverage: 0.7,
  estimatedEffort: {
    developmentHours: 50,
    testingHours: 10,
    deploymentHours: 4,
    communicationHours: 6,
    confidence: 0.7,
  },
  externalCostsCny: 300,
  complianceFlags: [],
  missingInformation: [],
  assumptions: [],
};

describe('rescoreAllScores（集成）', () => {
  let harness: DomainHarness;

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
  });

  afterEach(async () => {
    await harness.close();
  });

  /** 已分析商机：project 分析 + Score + 冗余列 */
  async function seedAnalyzedOpportunity(overrides: {
    category?: 'development' | 'automation';
    withLatestScore?: boolean;
  }): Promise<string> {
    const sourceId = await harness.seedSource('manual');
    const analysis = await harness.db.analysis.create({
      data: {
        opportunityId: (
          await harness.db.opportunity.create({
            data: {
              ...makeOpportunityInput(sourceId),
              category: overrides.category ?? 'development',
            },
          })
        ).id,
        type: overrides.category === 'automation' ? 'automation' : 'project',
        status: 'succeeded',
        userPrompt: 'p',
        modelId: 'fake-model',
        skillVersion: 'project-scout@1.0.0',
        promptHash: 'x'.repeat(12),
        result: PROJECT_RESULT,
      },
    });
    const opportunity = await harness.db.opportunity.findUniqueOrThrow({
      where: { id: analysis.opportunityId },
    });
    if (overrides.withLatestScore === false) {
      return opportunity.id;
    }
    const score = await harness.db.score.create({
      data: {
        analysisId: analysis.id,
        totalScore: 10,
        confidence: 0.5,
        recommendation: 'no',
        breakdown: {},
        economics: {},
        inputSnapshot: {},
        scoringVersion: 'scoring@1',
      },
    });
    await harness.db.opportunity.update({
      where: { id: opportunity.id },
      data: { latestScoreId: score.id, latestScore: 10, latestRecommendation: 'no' },
    });
    return opportunity.id;
  }

  it('按当前设置重算：插入新 Score 并更新冗余列，不发事件', async () => {
    const id = await seedAnalyzedOpportunity({});

    const count = await rescoreAllScores(harness.db);

    expect(count).toBe(1);
    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    // 重算后全部维度 level=5 → 总分应远高于种子里的 10
    expect(opportunity.latestScore).toBeGreaterThan(10);
    expect(opportunity.latestScoreId).not.toBeNull();
    const scores = await harness.db.score.findMany({ orderBy: { createdAt: 'asc' } });
    expect(scores).toHaveLength(2);
    expect(opportunity.latestScoreId).toBe(scores.find((s) => s.id !== scores[0]?.id)?.id ?? null);
    expect(await harness.db.outboxEvent.count()).toBe(0);
  });

  it('策略修改后重算结果反映新设置', async () => {
    const id = await seedAnalyzedOpportunity({});
    // unknownDimensionScore 40 → 0：未知维度分下降，总分变化
    await harness.db.setting.update({
      where: { id: 'default' },
      data: { policy: ScoringPolicySchema.parse({ unknownDimensionScore: 0 }) },
    });

    await rescoreAllScores(harness.db);

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.latestScore).toBeLessThan(100);
  });

  it('没有 latestScoreId 的商机跳过', async () => {
    await seedAnalyzedOpportunity({ withLatestScore: false });

    const count = await rescoreAllScores(harness.db);

    expect(count).toBe(0);
    expect(await harness.db.score.count()).toBe(0);
  });
});
