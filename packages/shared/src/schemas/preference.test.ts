import { describe, expect, it } from 'vitest';

import { PreferenceSchema } from './preference';
import { ScoringPolicySchema } from './scoring-policy';
import { SourceConfigSchema } from './source-config';

describe('设置 schema 默认值（02 §3 种子数据）', () => {
  it('PreferenceSchema.parse({}) 得到全部默认值', () => {
    const preference = PreferenceSchema.parse({});

    expect(preference.skills.strong).toContain('TypeScript');
    expect(preference.skills.avoid).toContain('嵌入式');
    expect(preference.targetHourlyCents).toBe(20000);
    expect(preference.minBudgetCents).toBe(100000);
    expect(preference.riskBufferRate).toBe(0.2);
    expect(preference.platformFeeRates).toEqual({ programmer_inn: 0.1, zbj: 0.2, manual: 0 });
    expect(preference.autoAnalyze).toBe(true);
    expect(preference.qualifiedThreshold).toBe(75);
    expect(preference.classificationMinConfidence).toBe(0.6);
    expect(preference.excludeKeywords).toContain('刷单');
  });

  it('ScoringPolicySchema.parse({}) 得到全部默认值', () => {
    const policy = ScoringPolicySchema.parse({});

    expect(policy.weights.development).toEqual({
      commercialValue: 25,
      techMatch: 20,
      aiEfficiency: 20,
      timeReturn: 15,
      requirementClarity: 10,
      deliveryRisk: 10,
    });
    expect(policy.weights.automation).toEqual({
      feasibility: 30,
      incomeSpace: 25,
      repeatability: 20,
      humanIntervention: 15,
      complianceRisk: 10,
    });
    expect(policy.unknownDimensionScore).toBe(40);
    expect(policy.uncertaintyBufferMax).toBe(0.3);
    expect(policy.priceHighMultiplier).toBe(1.3);
    expect(policy.priceRoundingCents).toBe(10000);
    expect(policy.timeReturnCurve).toEqual([
      [0, 0],
      [0.5, 25],
      [1, 75],
      [1.5, 100],
    ]);
    expect(policy.recommendation.strongYes).toEqual({ minScore: 80, minConfidence: 0.6 });
    expect(policy.recommendation.yes.minScore).toBe(65);
    expect(policy.recommendation.maybe.minScore).toBe(50);
  });

  it('SourceConfigSchema.parse({}) 得到全部默认值', () => {
    const config = SourceConfigSchema.parse({});

    expect(config.listUrls).toEqual([]);
    expect(config.maxItemsPerRun).toBe(20);
    expect(config.maxPagesPerRun).toBe(30);
    expect(config.minIntervalMs).toBe(8000);
    expect(config.scheduleCron).toBe('0 9,13,18 * * *');
  });

  it('超出约束的值被拒绝', () => {
    expect(() => PreferenceSchema.parse({ targetHourlyCents: 0 })).toThrow();
    expect(() => PreferenceSchema.parse({ riskBufferRate: 1.5 })).toThrow();
    expect(() => ScoringPolicySchema.parse({ unknownDimensionScore: 101 })).toThrow();
    expect(() => SourceConfigSchema.parse({ minIntervalMs: 1000 })).toThrow();
    expect(() => SourceConfigSchema.parse({ listUrls: ['not-a-url'] })).toThrow();
  });
});
