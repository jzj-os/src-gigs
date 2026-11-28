import { describe, expect, it } from 'vitest';

import { buildAnalysisDisplay, formatDeviation } from './analysis-display';

describe('buildAnalysisDisplay', () => {
  it('development 结果提取摘要、业务目标、AI 覆盖率与跟进建议', () => {
    const display = buildAnalysisDisplay(
      {
        summary: '做一个报表系统',
        businessGoal: '统一数据口径',
        functionalScope: ['导入'],
        deliverables: ['源码'],
        implicitRequirements: [],
        technicalPlan: { stack: ['TS'], modules: ['web'], approach: '分层' },
        commercialValue: { level: 3, confidence: 0.6, evidence: ['e'] },
        techMatch: { level: 3, confidence: 0.6, evidence: ['e'] },
        requirementClarity: { level: 3, confidence: 0.6, evidence: ['e'] },
        deliveryRisk: { level: 2, confidence: 0.6, evidence: ['e'] },
        aiCoverage: 0.7,
        aiCoverageNote: 'CRUD 适合 AI',
        estimatedEffort: {
          developmentHours: 20,
          testingHours: 4,
          deploymentHours: 2,
          communicationHours: 2,
          confidence: 0.6,
        },
        externalCostsCny: 0,
        risks: [],
        complianceFlags: [],
        missingInformation: [],
        customerQuestions: [],
        assumptions: [],
        followUpAdvice: '可以跟进',
      },
      'development',
    );
    expect(display).not.toBeNull();
    expect(display?.summary).toBe('做一个报表系统');
    expect(display?.businessGoal).toBe('统一数据口径');
    expect(display?.workflow).toBe('');
    expect(display?.aiCoverage).toBe(0.7);
    expect(display?.followUpAdvice).toBe('可以跟进');
  });

  it('automation 结果提取流程步骤与 AI 覆盖率', () => {
    const display = buildAnalysisDisplay(
      {
        summary: '自动化对账',
        workflow: [{ step: '下载账单', automatable: 'full', method: 'script' }],
        inputRequirements: [],
        outputRequirements: [],
        acceptanceCriteria: [],
        toolchain: [],
        humanCheckpoints: [],
        feasibility: { level: 3, confidence: 0.6, evidence: ['e'] },
        repeatability: { level: 3, confidence: 0.6, evidence: ['e'] },
        humanIntervention: { level: 2, confidence: 0.6, evidence: ['e'] },
        complianceRisk: { level: 1, confidence: 0.6, evidence: ['e'] },
        productizationPotential: { level: 3, confidence: 0.6, evidence: ['e'] },
        automationCoverage: 0.8,
        effort: {
          setupHours: 8,
          runs: 20,
          humanHoursPerRun: 0.5,
          aiCostPerRunCny: 1,
          confidence: 0.6,
        },
        externalCostsCny: 0,
        risks: [],
        complianceFlags: [],
        missingInformation: [],
        customerQuestions: [],
        assumptions: [],
        followUpAdvice: '建议试跑',
      },
      'automation',
    );
    expect(display?.workflow).toBe('下载账单');
    expect(display?.aiCoverage).toBe(0.8);
    expect(display?.businessGoal).toBe('');
  });

  it('结果不合法或分类未知时返回 null', () => {
    expect(buildAnalysisDisplay({ nope: 1 }, 'development')).toBeNull();
    expect(buildAnalysisDisplay({}, 'other')).toBeNull();
  });
});

describe('formatDeviation', () => {
  it('偏差为比值，按百分比带符号显示', () => {
    expect(formatDeviation(0.25)).toBe('+25.0%');
  });
  it('负偏差带减号（实际 14 小时 / 估算 28 小时 → -50.0%）', () => {
    expect(formatDeviation(-0.5)).toBe('-50.0%');
  });
  it('null 显示 —', () => {
    expect(formatDeviation(null)).toBe('—');
  });
});
