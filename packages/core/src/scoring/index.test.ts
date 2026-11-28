import { describe, expect, it } from 'vitest';

import {
  PreferenceSchema,
  ScoringPolicySchema,
  ScoreOutputSchema,
  type AutomationAnalysisResult,
  type DimensionJudgement,
  type ProjectAnalysisResult,
  type ScoringPolicy,
} from '@os/shared';

import { scoreAutomation, scoreDevelopment, type ScoringInput } from './index';

const PREFERENCE = PreferenceSchema.parse({});
const POLICY: ScoringPolicy = ScoringPolicySchema.parse({});

const LLM_DIM_5: DimensionJudgement = { level: 5, confidence: 1, evidence: ['明确'] };

function makeProjectAnalysis(
  overrides: Partial<ProjectAnalysisResult> = {},
): ProjectAnalysisResult {
  return {
    commercialValue: { level: 5, confidence: 1, evidence: ['预算明确'] },
    techMatch: { level: 5, confidence: 1, evidence: ['TypeScript'] },
    requirementClarity: { level: 5, confidence: 1, evidence: ['需求清晰'] },
    deliveryRisk: { level: 5, confidence: 1, evidence: ['范围明确'] },
    aiCoverage: 1,
    estimatedEffort: {
      developmentHours: 10,
      testingHours: 2,
      deploymentHours: 1,
      communicationHours: 1,
      confidence: 1,
    },
    externalCostsCny: 0,
    complianceFlags: [],
    missingInformation: ['部署环境未知'],
    assumptions: [],
    ...overrides,
  };
}

function makeAutomationAnalysis(
  overrides: Partial<AutomationAnalysisResult> = {},
): AutomationAnalysisResult {
  return {
    feasibility: LLM_DIM_5,
    repeatability: LLM_DIM_5,
    humanIntervention: LLM_DIM_5,
    complianceRisk: LLM_DIM_5,
    productizationPotential: LLM_DIM_5,
    effort: {
      setupHours: 6,
      runs: 30,
      humanHoursPerRun: 0.2,
      aiCostPerRunCny: 1.5,
      confidence: 1,
    },
    externalCostsCny: 100,
    complianceFlags: [],
    missingInformation: [],
    assumptions: [],
    ...overrides,
  };
}

const DEV_INPUT: ScoringInput<ProjectAnalysisResult> = {
  analysis: makeProjectAnalysis(),
  budget: { minCents: 420000, maxCents: null }, // 时薪比 ≥ 1.5 → timeReturn 100
  sourceCode: 'manual',
  preference: PREFERENCE,
  policy: POLICY,
};

describe('scoreDevelopment（04-scoring.md §7/§9）', () => {
  it('§9 全部维度 level=5、预算充足 → total=100、strong_yes', () => {
    const output = scoreDevelopment(DEV_INPUT);
    expect(output.totalScore).toBe(100);
    expect(output.confidence).toBe(1);
    expect(output.recommendation).toBe('strong_yes');
    expect(output.scoringVersion).toBe('scoring@1');
    expect(output.breakdown.unknownCount).toBe(0);
  });

  it('§9 预算未知 → timeReturn unknown（score=40）、置信度下降、penalties 有说明', () => {
    const output = scoreDevelopment({ ...DEV_INPUT, budget: { minCents: null, maxCents: null } });
    const timeReturn = output.breakdown.dimensions.find((d) => d.key === 'timeReturn');
    expect(timeReturn?.unknown).toBe(true);
    expect(timeReturn?.score).toBe(40);
    expect(timeReturn?.confidence).toBe(0);
    expect(output.confidence).toBeLessThan(1);
    expect(output.breakdown.unknownCount).toBe(1);
    expect(output.breakdown.penalties.some((p) => p.includes('时间收益'))).toBe(true);
    expect(output.breakdown.penalties.some((p) => p.includes('预算未知'))).toBe(true);
  });

  it('§9 权重合计 50 与权重 ×2 的结果一致', () => {
    const halfWeights = ScoringPolicySchema.parse({
      weights: {
        development: {
          commercialValue: 12.5,
          techMatch: 10,
          aiEfficiency: 10,
          timeReturn: 7.5,
          requirementClarity: 5,
          deliveryRisk: 5,
        },
        automation: {},
      },
    });
    const withHalf = scoreDevelopment({ ...DEV_INPUT, policy: halfWeights });
    const withFull = scoreDevelopment(DEV_INPUT);
    expect(withHalf.totalScore).toBe(withFull.totalScore);
    expect(withHalf.confidence).toBe(withFull.confidence);
    expect(withHalf.recommendation).toBe(withFull.recommendation);
  });

  it('§9 complianceFlags 非空 → recommendation=no，总分照算', () => {
    const output = scoreDevelopment({
      ...DEV_INPUT,
      analysis: makeProjectAnalysis({ complianceFlags: ['bulk_account' as const] }),
    });
    expect(output.recommendation).toBe('no');
    expect(output.totalScore).toBeGreaterThan(0);
    expect(output.breakdown.vetoReasons).toHaveLength(1);
    expect(output.breakdown.vetoReasons[0]).toContain('bulk_account');
  });

  it('techMatch 等级 0-1 且置信度 ≥0.7 → 一票否决', () => {
    const output = scoreDevelopment({
      ...DEV_INPUT,
      analysis: makeProjectAnalysis({
        techMatch: { level: 1, confidence: 0.8, evidence: ['要求 iOS 原生'] },
      }),
    });
    expect(output.recommendation).toBe('no');
    expect(output.breakdown.vetoReasons.some((r) => r.includes('技术匹配'))).toBe(true);
  });

  it('techMatch 等级 1 但置信度 <0.7 → 不否决', () => {
    const output = scoreDevelopment({
      ...DEV_INPUT,
      analysis: makeProjectAnalysis({
        techMatch: { level: 1, confidence: 0.69, evidence: ['要求不熟悉的技术'] },
      }),
    });
    expect(output.recommendation).not.toBe('no');
    expect(output.breakdown.vetoReasons).toHaveLength(0);
  });

  it('§9 humanHours=0 → 不抛异常，timeReturn unknown，zero_hours 标记', () => {
    const output = scoreDevelopment({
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
    const timeReturn = output.breakdown.dimensions.find((d) => d.key === 'timeReturn');
    expect(timeReturn?.unknown).toBe(true);
    expect(output.economics.flags).toContain('zero_hours');
  });

  it.each([
    ['时薪比 0.75 → timeReturn=50', { minCents: 210000, maxCents: null }, 50],
    ['时薪比 3.0 → timeReturn=100（端点）', { minCents: 840000, maxCents: null }, 100],
  ])('%s', (_name, budget, expected) => {
    const output = scoreDevelopment({ ...DEV_INPUT, budget });
    expect(output.breakdown.dimensions.find((d) => d.key === 'timeReturn')?.score).toBe(expected);
  });

  it('§9 同一输入两次调用深度相等（输出确定性）', () => {
    expect(scoreDevelopment(DEV_INPUT)).toEqual(scoreDevelopment(DEV_INPUT));
    const output = scoreAutomation({
      analysis: makeAutomationAnalysis(),
      budget: { minCents: 300000, maxCents: null },
      sourceCode: 'manual',
      preference: PREFERENCE,
      policy: POLICY,
    });
    expect(
      scoreAutomation({
        analysis: makeAutomationAnalysis(),
        budget: { minCents: 300000, maxCents: null },
        sourceCode: 'manual',
        preference: PREFERENCE,
        policy: POLICY,
      }),
    ).toEqual(output);
  });

  it('missingInformation 透传到明细', () => {
    const output = scoreDevelopment(DEV_INPUT);
    expect(output.breakdown.missingInformation).toEqual(['部署环境未知']);
  });

  it('总分低于 maybe 阈值 → no', () => {
    const output = scoreDevelopment({
      ...DEV_INPUT,
      analysis: makeProjectAnalysis({
        commercialValue: { level: 0, confidence: 0.9, evidence: ['报价极低'] },
        techMatch: { level: 0, confidence: 0.9, evidence: ['完全陌生的技术'] },
        requirementClarity: { level: 0, confidence: 0.9, evidence: ['需求模糊'] },
        deliveryRisk: { level: 0, confidence: 0.9, evidence: ['风险极高'] },
        aiCoverage: 0,
      }),
    });
    expect(output.recommendation).toBe('no');
    expect(output.totalScore).toBeLessThan(50);
  });

  it('低于 strong_yes 分数线但达到 yes 线 → yes', () => {
    const output = scoreDevelopment({
      ...DEV_INPUT,
      analysis: makeProjectAnalysis({
        commercialValue: { level: 0, confidence: 0.9, evidence: ['报价极低'] },
      }),
    });
    // 商业价值 0 分（权重 25）→ total=75 → yes（65-79）
    expect(output.recommendation).toBe('yes');
  });
});

describe('scoreAutomation（04-scoring.md §7）', () => {
  const AUT_INPUT: ScoringInput<AutomationAnalysisResult> = {
    analysis: makeAutomationAnalysis(),
    budget: { minCents: 300000, maxCents: null },
    sourceCode: 'manual',
    preference: PREFERENCE,
    policy: POLICY,
  };

  it('全部维度 level=5、预算充足 → strong_yes', () => {
    const output = scoreAutomation(AUT_INPUT);
    expect(output.recommendation).toBe('strong_yes');
    expect(output.breakdown.category).toBe('automation');
    // 净时薪 237.9 元，时薪比 1.19 → incomeSpace=84（曲线插值）
    expect(output.breakdown.dimensions.find((d) => d.key === 'incomeSpace')?.score).toBe(84);
    // 30×100 + 25×84 + 20×100 + 15×100 + 10×100 = 9600 → total=96
    expect(output.totalScore).toBe(96);
  });

  it('预算未知 → incomeSpace unknown，penalties 提及收益空间', () => {
    const output = scoreAutomation({ ...AUT_INPUT, budget: { minCents: null, maxCents: null } });
    expect(output.breakdown.dimensions.find((d) => d.key === 'incomeSpace')?.unknown).toBe(true);
    expect(output.breakdown.penalties.some((p) => p.includes('收益空间'))).toBe(true);
  });

  it('complianceFlags 非空 → recommendation=no', () => {
    const output = scoreAutomation({
      ...AUT_INPUT,
      analysis: makeAutomationAnalysis({ complianceFlags: ['fake_content' as const] }),
    });
    expect(output.recommendation).toBe('no');
    expect(output.totalScore).toBeGreaterThan(0);
  });

  it('productizationPotential 不计入总分维度', () => {
    const output = scoreAutomation({
      ...AUT_INPUT,
      analysis: makeAutomationAnalysis({
        productizationPotential: { level: 0, confidence: 1, evidence: ['不可复用'] },
      }),
    });
    expect(output.breakdown.dimensions.some((d) => d.key === 'productizationPotential')).toBe(
      false,
    );
    // 与默认 fixture 同为 96（incomeSpace=84），产品化潜力等级不影响总分
    expect(output.totalScore).toBe(96);
  });

  it('输出通过 ScoreOutputSchema 校验', () => {
    const output = scoreAutomation(AUT_INPUT);
    expect(ScoreOutputSchema.safeParse(output).success).toBe(true);
  });
});
