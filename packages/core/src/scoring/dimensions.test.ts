import { describe, expect, it } from 'vitest';

import {
  PreferenceSchema,
  type AutomationAnalysisResult,
  type ProjectAnalysisResult,
  type ScoringPolicy,
  ScoringPolicySchema,
} from '@os/shared';

import { scoreAutomationEconomics, scoreDevelopmentEconomics, type Budget } from './economics';
import { automationDimensions, developmentDimensions, judgementToScore } from './dimensions';

const PREFERENCE = PreferenceSchema.parse({});
const POLICY: ScoringPolicy = ScoringPolicySchema.parse({});

function makeProjectAnalysis(
  overrides: Partial<ProjectAnalysisResult> = {},
): ProjectAnalysisResult {
  return {
    commercialValue: { level: 4, confidence: 0.8, evidence: ['预算明确'] },
    techMatch: { level: 5, confidence: 0.9, evidence: ['TypeScript'] },
    requirementClarity: { level: 4, confidence: 0.8, evidence: ['需求清晰'] },
    deliveryRisk: { level: 4, confidence: 0.9, evidence: ['范围明确'] },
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

function makeAutomationAnalysis(
  overrides: Partial<AutomationAnalysisResult> = {},
): AutomationAnalysisResult {
  return {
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
    ...overrides,
  };
}

describe('judgementToScore（04-scoring.md §4.1）', () => {
  it.each([
    [0, 0],
    [1, 20],
    [3, 60],
    [5, 100],
  ] as const)('level=%d 换算为 level*20=%d 分', (level, expected) => {
    const result = judgementToScore({ level, confidence: 0.9, evidence: ['x'] }, POLICY);
    expect(result.score).toBe(expected);
    expect(result.unknown).toBe(false);
    expect(result.confidence).toBe(0.9);
  });

  it('level=null 时按保守分 40 计，confidence=0，unknown=true', () => {
    const result = judgementToScore(
      { level: null, confidence: 0.7, evidence: ['原文未提及'] },
      POLICY,
    );
    expect(result.score).toBe(40);
    expect(result.confidence).toBe(0);
    expect(result.unknown).toBe(true);
  });

  it('保守分来自 policy.unknownDimensionScore', () => {
    const policy = ScoringPolicySchema.parse({ unknownDimensionScore: 60 });
    expect(judgementToScore({ level: null, confidence: 0.7, evidence: ['x'] }, policy).score).toBe(
      60,
    );
  });
});

describe('developmentDimensions（04-scoring.md §4.2）', () => {
  const analysis = makeProjectAnalysis();
  const buildDims = (budget: Budget) => {
    const economics = scoreDevelopmentEconomics({
      analysis,
      budget,
      sourceCode: 'manual', // 费率 0，便于手算
      preference: PREFERENCE,
      policy: POLICY,
    });
    return developmentDimensions({
      analysis,
      policy: POLICY,
      economics,
      targetHourlyCents: PREFERENCE.targetHourlyCents,
    });
  };

  it('包含全部 6 个维度并带中文名', () => {
    const dims = buildDims({ minCents: 210000, maxCents: null });
    expect(dims.map((d) => d.key)).toEqual([
      'commercialValue',
      'techMatch',
      'aiEfficiency',
      'timeReturn',
      'requirementClarity',
      'deliveryRisk',
    ]);
    expect(dims.map((d) => d.label)).toEqual([
      '商业价值',
      '技术匹配',
      'AI 开发效率',
      '时间收益',
      '需求确定性',
      '交付风险',
    ]);
  });

  it('LLM 维度按 level*20 换算且 source=llm', () => {
    const dims = buildDims({ minCents: 210000, maxCents: null });
    const techMatch = dims.find((d) => d.key === 'techMatch');
    expect(techMatch?.score).toBe(100);
    expect(techMatch?.source).toBe('llm');
    expect(techMatch?.evidence).toEqual(['TypeScript']);
    expect(dims.find((d) => d.key === 'commercialValue')?.score).toBe(80);
  });

  it('aiEfficiency = round(aiCoverage*100)，confidence 取工时置信度', () => {
    const dims = buildDims({ minCents: 210000, maxCents: null });
    const aiEfficiency = dims.find((d) => d.key === 'aiEfficiency');
    expect(aiEfficiency?.score).toBe(80);
    expect(aiEfficiency?.confidence).toBe(0.5);
    expect(aiEfficiency?.source).toBe('computed');
  });

  it('预算已知时 timeReturn 按曲线插值（时薪比 0.75 → 50）', () => {
    const dims = buildDims({ minCents: 210000, maxCents: null });
    const timeReturn = dims.find((d) => d.key === 'timeReturn');
    // 净收入 = 210000 × (1-0) = 210000，humanHours=14 → 时薪 15000 分（150 元）
    // ratio = 150/200 = 0.75 → 曲线插值 50
    expect(timeReturn?.score).toBe(50);
    expect(timeReturn?.unknown).toBe(false);
    expect(timeReturn?.source).toBe('computed');
  });

  it('预算未知时 timeReturn 为 unknown（保守分 40，confidence 0）', () => {
    const dims = buildDims({ minCents: null, maxCents: null });
    const timeReturn = dims.find((d) => d.key === 'timeReturn');
    expect(timeReturn?.unknown).toBe(true);
    expect(timeReturn?.score).toBe(40);
    expect(timeReturn?.confidence).toBe(0);
  });

  it('humanHours=0 时 timeReturn 为 unknown', () => {
    const analysis = makeProjectAnalysis({
      estimatedEffort: {
        developmentHours: 0,
        testingHours: 0,
        deploymentHours: 0,
        communicationHours: 0,
        confidence: 0.5,
      },
    });
    const economics = scoreDevelopmentEconomics({
      analysis,
      budget: { minCents: 210000, maxCents: null },
      sourceCode: 'manual',
      preference: PREFERENCE,
      policy: POLICY,
    });
    const dims = developmentDimensions({
      analysis,
      policy: POLICY,
      economics,
      targetHourlyCents: PREFERENCE.targetHourlyCents,
    });
    expect(dims.find((d) => d.key === 'timeReturn')?.unknown).toBe(true);
  });
});

describe('automationDimensions（04-scoring.md §4.3）', () => {
  const buildDims = (
    overrides: Partial<AutomationAnalysisResult> = {},
    budget: Budget = { minCents: 300000, maxCents: null },
  ) => {
    const analysis = makeAutomationAnalysis(overrides);
    const economics = scoreAutomationEconomics({
      analysis,
      budget,
      sourceCode: 'manual',
      preference: PREFERENCE,
      policy: POLICY,
    });
    return automationDimensions({
      analysis,
      policy: POLICY,
      economics,
      targetHourlyCents: PREFERENCE.targetHourlyCents,
    });
  };

  it('包含全部 5 个维度并带中文名', () => {
    const dims = buildDims();
    expect(dims.map((d) => d.key)).toEqual([
      'feasibility',
      'incomeSpace',
      'repeatability',
      'humanIntervention',
      'complianceRisk',
    ]);
    expect(dims.map((d) => d.label)).toEqual([
      '自动化可行性',
      '收益空间',
      '重复执行价值',
      '人工介入成本',
      '合规与交付风险',
    ]);
  });

  it('LLM 维度按 level*20 换算', () => {
    const dims = buildDims();
    expect(dims.find((d) => d.key === 'feasibility')?.score).toBe(80);
    expect(dims.find((d) => d.key === 'repeatability')?.score).toBe(100);
    expect(dims.find((d) => d.key === 'complianceRisk')?.source).toBe('llm');
  });

  it('incomeSpace 按曲线插值', () => {
    // 净收入 = 300000 × (1-0) − 成本 14500 = 285500；humanHours = 6 + 0.2×30 = 12
    // 时薪 = 23791.67 分（237.9 元）→ ratio ≈ 1.19 → 在 [1,75]-[1.5,100] 段插值 84
    const dims = buildDims();
    const incomeSpace = dims.find((d) => d.key === 'incomeSpace');
    expect(incomeSpace?.score).toBe(84);
    expect(incomeSpace?.source).toBe('computed');
  });

  it('预算未知时 incomeSpace 为 unknown（保守分 40）', () => {
    const dims = buildDims({}, { minCents: null, maxCents: null });
    const incomeSpace = dims.find((d) => d.key === 'incomeSpace');
    expect(incomeSpace?.unknown).toBe(true);
    expect(incomeSpace?.score).toBe(40);
    expect(incomeSpace?.confidence).toBe(0);
  });

  it('humanHours=0 时 incomeSpace 为 unknown', () => {
    const dims = buildDims({
      effort: { setupHours: 0, runs: 1, humanHoursPerRun: 0, aiCostPerRunCny: 1, confidence: 0.5 },
    });
    expect(dims.find((d) => d.key === 'incomeSpace')?.unknown).toBe(true);
  });
});
