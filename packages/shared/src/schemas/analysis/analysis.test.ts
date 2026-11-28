import { describe, expect, it } from 'vitest';

import { AutomationAnalysisSchema } from './automation';
import { ClassificationSchema } from './classification';
import { ComplianceFlagSchema, DimensionSchema, RiskSchema, StrListSchema } from './common';
import { ProjectAnalysisSchema } from './project';

const DIMENSION = { level: 3, confidence: 0.7, evidence: ['需求中明确提到'] };

const validProjectInput = () => ({
  summary: '为企业开发客户管理小程序',
  businessGoal: '管理客户线索',
  functionalScope: ['客户列表', '跟进记录'],
  deliverables: ['小程序源码'],
  implicitRequirements: ['部署到客户服务器'],
  technicalPlan: { stack: ['微信小程序'], modules: ['客户模块'], approach: '前后端分离' },
  commercialValue: DIMENSION,
  techMatch: DIMENSION,
  requirementClarity: DIMENSION,
  deliveryRisk: DIMENSION,
  aiCoverage: 0.8,
  aiCoverageNote: '前端页面适合 AI，支付对接需人工',
  estimatedEffort: {
    developmentHours: 40,
    testingHours: 8,
    deploymentHours: 2,
    communicationHours: 4,
    confidence: 0.7,
  },
  externalCostsCny: 500,
  risks: [],
  complianceFlags: [],
  missingInformation: ['部署环境未知'],
  customerQuestions: ['是否有设计稿'],
  assumptions: ['按单人开发估算'],
  followUpAdvice: '建议先确认部署环境再报价',
});

const validAutomationInput = () => ({
  summary: '每日报表自动整理',
  workflow: [{ step: '下载原始数据', automatable: 'full', method: 'script' }],
  inputRequirements: ['后台导出权限'],
  outputRequirements: ['Excel 报表'],
  acceptanceCriteria: ['数据与后台一致'],
  toolchain: ['Python'],
  humanCheckpoints: ['发送前人工抽查'],
  feasibility: DIMENSION,
  repeatability: DIMENSION,
  humanIntervention: DIMENSION,
  complianceRisk: DIMENSION,
  productizationPotential: DIMENSION,
  automationCoverage: 0.9,
  effort: {
    setupHours: 6,
    runs: 30,
    humanHoursPerRun: 0.2,
    aiCostPerRunCny: 1.5,
    confidence: 0.6,
  },
  externalCostsCny: 100,
  risks: [],
  complianceFlags: [],
  missingInformation: [],
  customerQuestions: [],
  assumptions: [],
  followUpAdvice: '可跟进',
});

describe('ClassificationSchema', () => {
  it('解析合法的分类结果', () => {
    const result = ClassificationSchema.parse({
      category: 'development',
      confidence: 0.9,
      reason: '交付物是小程序源码',
    });
    expect(result.category).toBe('development');
  });

  it.each(['design', '', null])('拒绝非法分类 %j', (category) => {
    expect(() => ClassificationSchema.parse({ category, confidence: 0.9, reason: 'x' })).toThrow();
  });
});

describe('DimensionSchema', () => {
  it('level 为 null 时表示信息不足', () => {
    expect(
      DimensionSchema.parse({ level: null, confidence: 0, evidence: ['未提及'] }).level,
    ).toBeNull();
  });

  it.each([
    { level: 6, confidence: 0.5, evidence: ['x'] },
    { level: 1, confidence: 1.5, evidence: ['x'] },
    { level: 1, confidence: 0.5, evidence: [] },
  ])('拒绝非法维度 %j', (dim) => {
    expect(() => DimensionSchema.parse(dim)).toThrow();
  });
});

describe('RiskSchema', () => {
  it('解析合法风险，mitigation 可省略', () => {
    const risk = RiskSchema.parse({
      type: 'scope',
      severity: 'high',
      description: '需求边界不清',
    });
    expect(risk.mitigation).toBeUndefined();
  });

  it.each(['unknown_type', 'fatal'])('拒绝非法字段值 %s', (value) => {
    expect(() => RiskSchema.parse({ type: value, severity: 'low', description: 'x' })).toThrow();
    expect(() => RiskSchema.parse({ type: 'scope', severity: value, description: 'x' })).toThrow();
  });
});

describe('StrListSchema', () => {
  it('拒绝超过上限数量的条目', () => {
    expect(() => StrListSchema(2).parse(['a', 'b', 'c'])).toThrow();
    expect(StrListSchema(2).parse(['a', 'b'])).toEqual(['a', 'b']);
  });

  it('拒绝超过单条长度上限的字符串', () => {
    expect(() => StrListSchema(2, 5).parse(['123456'])).toThrow();
  });
});

describe('ComplianceFlagSchema', () => {
  it('解析全部合规红线枚举值', () => {
    const flags = [
      'platform_rule_violation',
      'fake_content',
      'bulk_account',
      'copyright',
      'personal_data_unauthorized',
      'illegal',
      'off_platform_trade',
    ];
    for (const flag of flags) {
      expect(ComplianceFlagSchema.parse(flag)).toBe(flag);
    }
  });

  it('拒绝未知红线', () => {
    expect(() => ComplianceFlagSchema.parse(['tax_evasion'])).toThrow();
  });
});

describe('ProjectAnalysisSchema', () => {
  it('解析完整字段并剥离未知字段', () => {
    const result = ProjectAnalysisSchema.parse({
      ...validProjectInput(),
      totalScore: 99,
      recommendedPriceCents: 1,
    });
    expect(result.aiCoverage).toBe(0.8);
    expect(result).not.toHaveProperty('totalScore');
    expect(result).not.toHaveProperty('recommendedPriceCents');
  });

  it('拒绝缺少必填字段的输入', () => {
    const input = { ...validProjectInput() };
    delete (input as Record<string, unknown>).followUpAdvice;
    expect(() => ProjectAnalysisSchema.parse(input)).toThrow();
  });

  it.each([
    ['aiCoverage', 1.5],
    ['externalCostsCny', -1],
    ['summary', 'a'.repeat(501)],
  ])('拒绝非法 %s', (key, value) => {
    expect(() => ProjectAnalysisSchema.parse({ ...validProjectInput(), [key]: value })).toThrow();
  });

  it('estimatedEffort 工时超出上限被拒绝', () => {
    const input = validProjectInput();
    expect(() =>
      ProjectAnalysisSchema.parse({
        ...input,
        estimatedEffort: { ...input.estimatedEffort, developmentHours: 2001 },
      }),
    ).toThrow();
  });
});

describe('AutomationAnalysisSchema', () => {
  it('解析完整字段并剥离未知字段', () => {
    const result = AutomationAnalysisSchema.parse({
      ...validAutomationInput(),
      totalScore: 88,
      netIncomeCents: 5,
    });
    expect(result.effort.runs).toBe(30);
    expect(result).not.toHaveProperty('totalScore');
    expect(result).not.toHaveProperty('netIncomeCents');
  });

  it('workflow 至少包含一步、至多二十步', () => {
    expect(() =>
      AutomationAnalysisSchema.parse({ ...validAutomationInput(), workflow: [] }),
    ).toThrow();
    const steps = Array.from({ length: 21 }, (_, i) => ({
      step: `步骤 ${i}`,
      automatable: 'full',
      method: 'script',
    }));
    expect(() =>
      AutomationAnalysisSchema.parse({ ...validAutomationInput(), workflow: steps }),
    ).toThrow();
  });

  it('effort.runs 必须为不小于 1 的整数', () => {
    const input = validAutomationInput();
    expect(() =>
      AutomationAnalysisSchema.parse({ ...input, effort: { ...input.effort, runs: 0 } }),
    ).toThrow();
    expect(() =>
      AutomationAnalysisSchema.parse({ ...input, effort: { ...input.effort, runs: 1.5 } }),
    ).toThrow();
  });

  it('automatable 与 method 只允许枚举值', () => {
    expect(() =>
      AutomationAnalysisSchema.parse({
        ...validAutomationInput(),
        workflow: [{ step: 'x', automatable: 'auto', method: 'script' }],
      }),
    ).toThrow();
    expect(() =>
      AutomationAnalysisSchema.parse({
        ...validAutomationInput(),
        workflow: [{ step: 'x', automatable: 'full', method: 'magic' }],
      }),
    ).toThrow();
  });
});
