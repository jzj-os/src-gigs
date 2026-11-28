import { describe, expect, it } from 'vitest';

import { AutomationAnalysisResultSchema, ProjectAnalysisResultSchema } from './analysis-result';

const DIMENSION = { level: 3, confidence: 0.7, evidence: ['需求中明确提到'] };

describe('ProjectAnalysisResultSchema', () => {
  it('解析评分所需的最小字段集合', () => {
    const result = ProjectAnalysisResultSchema.parse({
      commercialValue: DIMENSION,
      techMatch: DIMENSION,
      requirementClarity: DIMENSION,
      deliveryRisk: DIMENSION,
      aiCoverage: 0.8,
      estimatedEffort: {
        developmentHours: 40,
        testingHours: 8,
        deploymentHours: 2,
        communicationHours: 4,
        confidence: 0.7,
      },
      externalCostsCny: 500,
      complianceFlags: [],
      missingInformation: ['部署环境未知'],
      assumptions: ['按单人开发估算'],
    });
    expect(result.estimatedEffort.developmentHours).toBe(40);
    expect(result.aiCoverage).toBe(0.8);
  });

  it('剥离 LLM 不允许输出的字段（总分、报价）', () => {
    const result = ProjectAnalysisResultSchema.parse({
      ...validProjectInput(),
      totalScore: 99,
      recommendedPriceCents: 1,
      hourlyNetCents: 2,
    });
    expect(result).not.toHaveProperty('totalScore');
    expect(result).not.toHaveProperty('recommendedPriceCents');
    expect(result).not.toHaveProperty('hourlyNetCents');
  });

  it('拒绝超出 0-1 的 aiCoverage', () => {
    expect(() =>
      ProjectAnalysisResultSchema.parse({ ...validProjectInput(), aiCoverage: 1.5 }),
    ).toThrow();
  });

  it('estimatedEffort 各字段不允许负数', () => {
    expect(() =>
      ProjectAnalysisResultSchema.parse({
        ...validProjectInput(),
        estimatedEffort: {
          developmentHours: -1,
          testingHours: 0,
          deploymentHours: 0,
          communicationHours: 0,
          confidence: 0.5,
        },
      }),
    ).toThrow();
  });
});

describe('AutomationAnalysisResultSchema', () => {
  it('解析评分所需的最小字段集合', () => {
    const result = AutomationAnalysisResultSchema.parse({
      feasibility: DIMENSION,
      repeatability: DIMENSION,
      humanIntervention: DIMENSION,
      complianceRisk: DIMENSION,
      productizationPotential: DIMENSION,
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
    });
    expect(result.effort.runs).toBe(30);
  });

  it('runs 至少为 1', () => {
    expect(() =>
      AutomationAnalysisResultSchema.parse({
        ...validAutomationInput(),
        effort: {
          setupHours: 1,
          runs: 0,
          humanHoursPerRun: 0.1,
          aiCostPerRunCny: 0,
          confidence: 0.5,
        },
      }),
    ).toThrow();
  });

  it('剥离评分不允许输出的字段', () => {
    const result = AutomationAnalysisResultSchema.parse({
      ...validAutomationInput(),
      totalScore: 88,
      netIncomeCents: 5,
    });
    expect(result).not.toHaveProperty('totalScore');
    expect(result).not.toHaveProperty('netIncomeCents');
  });
});

function validProjectInput() {
  return {
    commercialValue: DIMENSION,
    techMatch: DIMENSION,
    requirementClarity: DIMENSION,
    deliveryRisk: DIMENSION,
    aiCoverage: 0.5,
    estimatedEffort: {
      developmentHours: 40,
      testingHours: 8,
      deploymentHours: 2,
      communicationHours: 4,
      confidence: 0.7,
    },
    externalCostsCny: 0,
    complianceFlags: [],
    missingInformation: [],
    assumptions: [],
  };
}

function validAutomationInput() {
  return {
    feasibility: DIMENSION,
    repeatability: DIMENSION,
    humanIntervention: DIMENSION,
    complianceRisk: DIMENSION,
    productizationPotential: DIMENSION,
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
}
