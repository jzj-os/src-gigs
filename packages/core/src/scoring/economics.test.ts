import { describe, expect, it } from 'vitest';

import { PreferenceSchema, ScoringPolicySchema } from '@os/shared';

import type { AutomationAnalysisResult, ProjectAnalysisResult } from '@os/shared';

import { budgetCents, scoreDevelopmentEconomics, scoreAutomationEconomics } from './economics';

const PREFERENCE = PreferenceSchema.parse({});
const POLICY = ScoringPolicySchema.parse({});

function makeProjectAnalysis(
  overrides: Partial<ProjectAnalysisResult> = {},
): ProjectAnalysisResult {
  return {
    commercialValue: { level: 4, confidence: 0.8, evidence: ['预算明确'] },
    techMatch: { level: 5, confidence: 0.9, evidence: ['TypeScript'] },
    requirementClarity: { level: 4, confidence: 0.8, evidence: ['需求清晰'] },
    deliveryRisk: { level: 4, confidence: 0.8, evidence: ['范围明确'] },
    aiCoverage: 0.8,
    estimatedEffort: {
      developmentHours: 10,
      testingHours: 2,
      deploymentHours: 1,
      communicationHours: 1,
      confidence: 0.5,
    },
    externalCostsCny: 0,
    complianceFlags: [],
    missingInformation: [],
    assumptions: [],
    ...overrides,
  };
}

describe('budgetCents（04-scoring.md §5.1）', () => {
  it.each([
    [{ minCents: 200000, maxCents: 400000 }, 300000], // min 和 max 都有 → 中点
    [{ minCents: null, maxCents: 400000 }, 400000], // 只有 max → max
    [{ minCents: 300000, maxCents: null }, 300000], // 只有 min → min
    [{ minCents: null, maxCents: null }, null], // 都没有 → null（面议）
  ])('%j → %s', (budget, expected) => {
    expect(budgetCents(budget)).toBe(expected);
  });
});

describe('scoreDevelopmentEconomics（04-scoring.md §5.2）', () => {
  const DEV_INPUT = {
    analysis: makeProjectAnalysis(),
    budget: { minCents: null, maxCents: null },
    sourceCode: 'programmer_inn',
    preference: PREFERENCE,
    policy: POLICY,
  };

  it('计算三档报价：floor / recommended / high（向上取整到报价步长）', () => {
    // humanHours=14，uncertainty=(1-0.5)*0.3=0.15，buffered=14*1.35=18.9
    // floor       = ceilTo(14*20000/0.9=311111.1, 10000) = 320000
    // recommended = ceilTo(18.9*20000/0.9=420000, 10000) = 420000
    // high        = ceilTo(420000*1.3=546000, 10000) = 550000
    const economics = scoreDevelopmentEconomics(DEV_INPUT);
    expect(economics.price).toEqual({
      floorCents: 320000,
      recommendedCents: 420000,
      highCents: 550000,
    });
  });

  it('humanHours 为各段工时之和', () => {
    expect(scoreDevelopmentEconomics(DEV_INPUT).humanHours).toBe(14);
  });

  it('bufferedHours 含风险缓冲与不确定性缓冲', () => {
    // 14 * (1 + 0.2 + 0.15) = 18.9
    expect(scoreDevelopmentEconomics(DEV_INPUT).bufferedHours).toBeCloseTo(18.9, 10);
  });

  it('externalCostsCny 以分计', () => {
    const economics = scoreDevelopmentEconomics({
      ...DEV_INPUT,
      analysis: makeProjectAnalysis({ externalCostsCny: 500 }),
    });
    expect(economics.externalCostCents).toBe(50000);
  });

  it('预算未知时收益按推荐报价估算', () => {
    const economics = scoreDevelopmentEconomics(DEV_INPUT);
    expect(economics.revenueBasisSource).toBe('recommended_price');
    expect(economics.revenueBasisCents).toBe(420000);
    // netIncome = 420000 * (1 - 0.1) - 0
    expect(economics.netIncomeCents).toBe(378000);
    expect(economics.hourlyNetCents).toBeCloseTo(378000 / 14, 10);
  });

  it('预算已知时收益按预算估算', () => {
    const economics = scoreDevelopmentEconomics({
      ...DEV_INPUT,
      budget: { minCents: 200000, maxCents: 400000 },
    });
    expect(economics.revenueBasisSource).toBe('budget');
    expect(economics.revenueBasisCents).toBe(300000);
    expect(economics.netIncomeCents).toBe(300000 * 0.9);
    expect(economics.hourlyNetCents).toBeCloseTo((300000 * 0.9) / 14, 10);
  });

  it('未知来源的平台费率按 0 计', () => {
    const economics = scoreDevelopmentEconomics({
      ...DEV_INPUT,
      budget: { minCents: 300000, maxCents: null },
      sourceCode: 'unknown_source',
    });
    expect(economics.feeRate).toBe(0);
    expect(economics.netIncomeCents).toBe(300000);
  });

  it('预算低于 floorPrice 时标记 budget_below_floor', () => {
    const economics = scoreDevelopmentEconomics({
      ...DEV_INPUT,
      budget: { minCents: 100000, maxCents: null },
    });
    expect(economics.flags).toContain('budget_below_floor');
  });

  it('预算不低于 floorPrice 时不标记', () => {
    const economics = scoreDevelopmentEconomics({
      ...DEV_INPUT,
      budget: { minCents: 500000, maxCents: null },
    });
    expect(economics.flags).not.toContain('budget_below_floor');
  });

  it('humanHours=0 时标记 zero_hours 且时薪为 null，不抛异常', () => {
    const economics = scoreDevelopmentEconomics({
      ...DEV_INPUT,
      analysis: makeProjectAnalysis({
        estimatedEffort: {
          developmentHours: 0,
          testingHours: 0,
          deploymentHours: 0,
          communicationHours: 0,
          confidence: 0.5,
        },
      }),
    });
    expect(economics.flags).toContain('zero_hours');
    expect(economics.humanHours).toBe(0);
    expect(economics.hourlyNetCents).toBeNull();
  });

  it('assumptions 包含目标时薪、缓冲、平台费率说明与 LLM 假设', () => {
    const economics = scoreDevelopmentEconomics({
      ...DEV_INPUT,
      analysis: makeProjectAnalysis({ assumptions: ['按单人开发估算'] }),
    });
    expect(economics.assumptions.some((a) => a.includes('目标时薪 200 元'))).toBe(true);
    expect(economics.assumptions.some((a) => a.includes('风险缓冲 20%'))).toBe(true);
    expect(economics.assumptions.some((a) => a.includes('不确定性缓冲 15%'))).toBe(true);
    expect(economics.assumptions).toContain('平台费率 10%');
    expect(economics.assumptions).toContain('客户预算未知，收益按推荐报价估算');
    expect(economics.assumptions).toContain('按单人开发估算');
  });

  it('收益按推荐报价时 assumptions 说明预算未知，按预算时不说明', () => {
    const withBudget = scoreDevelopmentEconomics({
      ...DEV_INPUT,
      budget: { minCents: 300000, maxCents: null },
    });
    expect(withBudget.assumptions).not.toContain('客户预算未知，收益按推荐报价估算');
  });
});

describe('scoreAutomationEconomics（04-scoring.md §5.3）', () => {
  const AUTOMATION_ANALYSIS: AutomationAnalysisResult = {
    feasibility: { level: 4, confidence: 0.8, evidence: ['流程固定'] },
    repeatability: { level: 5, confidence: 0.9, evidence: ['每日重复'] },
    humanIntervention: { level: 4, confidence: 0.8, evidence: ['需人工抽查'] },
    complianceRisk: { level: 4, confidence: 0.8, evidence: ['无合规问题'] },
    productizationPotential: { level: 3, confidence: 0.6, evidence: ['可复用'] },
    effort: {
      setupHours: 6,
      runs: 30,
      humanHoursPerRun: 0.2,
      aiCostPerRunCny: 1.5,
      confidence: 0.6,
    },
    externalCostsCny: 100,
    complianceFlags: [],
    missingInformation: [],
    assumptions: [],
  };
  const AUT_INPUT = {
    analysis: AUTOMATION_ANALYSIS,
    budget: { minCents: 300000, maxCents: null },
    sourceCode: 'zbj',
    preference: PREFERENCE,
    policy: POLICY,
  };

  it('humanHours = setupHours + humanHoursPerRun * runs', () => {
    // 6 + 0.2 * 30 = 12
    expect(scoreAutomationEconomics(AUT_INPUT).humanHours).toBeCloseTo(12, 10);
  });

  it('成本 = AI 每次费用 × 次数 + 外部成本（以分计）', () => {
    // (1.5 * 30 + 100) * 100 = 14500
    expect(scoreAutomationEconomics(AUT_INPUT).externalCostCents).toBe(14500);
  });

  it('收益按预算计算：netIncome = 预算 × (1-费率) - 成本', () => {
    // 300000 * (1 - 0.2) - 14500 = 225500
    const economics = scoreAutomationEconomics(AUT_INPUT);
    expect(economics.revenueBasisSource).toBe('budget');
    expect(economics.netIncomeCents).toBe(225500);
    expect(economics.hourlyNetCents).toBeCloseTo(225500 / 12, 10);
  });

  it('自动化兼职不生成报价建议', () => {
    expect(scoreAutomationEconomics(AUT_INPUT).price).toBeUndefined();
    expect(scoreAutomationEconomics(AUT_INPUT).bufferedHours).toBeUndefined();
  });

  it('预算未知时收益与时薪为 null，assumptions 说明', () => {
    const economics = scoreAutomationEconomics({
      ...AUT_INPUT,
      budget: { minCents: null, maxCents: null },
    });
    expect(economics.revenueBasisCents).toBeNull();
    expect(economics.revenueBasisSource).toBeNull();
    expect(economics.netIncomeCents).toBeNull();
    expect(economics.hourlyNetCents).toBeNull();
    expect(economics.assumptions).toContain('客户预算未知，无法估算实际收益');
  });

  it('humanHours=0 时时薪为 null 且不抛异常', () => {
    const economics = scoreAutomationEconomics({
      ...AUT_INPUT,
      analysis: {
        ...AUTOMATION_ANALYSIS,
        effort: {
          setupHours: 0,
          runs: 1,
          humanHoursPerRun: 0,
          aiCostPerRunCny: 1,
          confidence: 0.5,
        },
      },
    });
    expect(economics.humanHours).toBe(0);
    expect(economics.hourlyNetCents).toBeNull();
  });
});
