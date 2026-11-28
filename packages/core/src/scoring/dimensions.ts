import type {
  AutomationAnalysisResult,
  DimensionJudgement,
  Economics,
  ProjectAnalysisResult,
  ScoringPolicy,
  ScoreDimension,
} from '@os/shared';

import { interpolate } from './math';

// 04-scoring.md §4：维度定义与换算。全部纯函数。

const LEVEL_SCORE_STEP = 20; // level 0-5 → 0-100

// §4.2 / §4.3 维度中文名（评分明细展示用）
export const DEVELOPMENT_DIMENSION_LABELS = {
  commercialValue: '商业价值',
  techMatch: '技术匹配',
  aiEfficiency: 'AI 开发效率',
  timeReturn: '时间收益',
  requirementClarity: '需求确定性',
  deliveryRisk: '交付风险',
} as const;

export const AUTOMATION_DIMENSION_LABELS = {
  feasibility: '自动化可行性',
  incomeSpace: '收益空间',
  repeatability: '重复执行价值',
  humanIntervention: '人工介入成本',
  complianceRisk: '合规与交付风险',
} as const;

export type DevelopmentDimensionKey = keyof typeof DEVELOPMENT_DIMENSION_LABELS;
export type AutomationDimensionKey = keyof typeof AUTOMATION_DIMENSION_LABELS;

export type JudgementScore = { score: number; confidence: number; unknown: boolean };

// §4.1 换算：score = level*20；level=null → 保守分、confidence=0、unknown=true
export function judgementToScore(
  judgement: DimensionJudgement,
  policy: ScoringPolicy,
): JudgementScore {
  if (judgement.level === null) {
    return { score: policy.unknownDimensionScore, confidence: 0, unknown: true };
  }
  return {
    score: judgement.level * LEVEL_SCORE_STEP,
    confidence: judgement.confidence,
    unknown: false,
  };
}

function formatPercent(rate: number): string {
  return `${Number.parseFloat((rate * 100).toFixed(1))}%`;
}

function formatYuan(cents: number): string {
  return `${Number.parseFloat((cents / 100).toFixed(2))} 元`;
}

function llmDimension(
  key: string,
  label: string,
  weight: number,
  judgement: DimensionJudgement,
  policy: ScoringPolicy,
): ScoreDimension {
  return {
    key,
    label,
    weight,
    ...judgementToScore(judgement, policy),
    source: 'llm',
    evidence: judgement.evidence,
  };
}

function computedDimension(
  key: string,
  label: string,
  weight: number,
  score: number,
  confidence: number,
  evidence: string[],
): ScoreDimension {
  return { key, label, weight, score, confidence, unknown: false, source: 'computed', evidence };
}

function unknownDimension(
  key: string,
  label: string,
  weight: number,
  reason: string,
  policy: ScoringPolicy,
): ScoreDimension {
  return {
    key,
    label,
    weight,
    score: policy.unknownDimensionScore,
    confidence: 0,
    unknown: true,
    source: 'computed',
    evidence: [reason],
  };
}

// aiEfficiency = round(aiCoverage*100)，confidence 取工时估算置信度（§4.2）
function aiEfficiencyDimension(
  aiCoverage: number,
  effortConfidence: number,
  weight: number,
): ScoreDimension {
  return computedDimension(
    'aiEfficiency',
    DEVELOPMENT_DIMENSION_LABELS.aiEfficiency,
    weight,
    Math.round(aiCoverage * 100),
    effortConfidence,
    [`AI 覆盖率 ${formatPercent(aiCoverage)}`],
  );
}

// §4.2 timeReturn / §4.3 incomeSpace：净时薪/目标时薪 → 曲线插值。
// 预算未知或工时为 0 时无法计算，按保守分计为 unknown。
function curveDimension(
  key: 'timeReturn' | 'incomeSpace',
  label: string,
  weight: number,
  economics: Economics,
  targetHourlyCents: number,
  effortConfidence: number,
  unknownReason: string,
  policy: ScoringPolicy,
): ScoreDimension {
  const hourlyNet = economics.hourlyNetCents;
  if (
    economics.revenueBasisSource !== 'budget' ||
    hourlyNet === null ||
    economics.humanHours <= 0
  ) {
    return unknownDimension(key, label, weight, unknownReason, policy);
  }
  const ratio = hourlyNet / targetHourlyCents;
  return computedDimension(
    key,
    label,
    weight,
    Math.round(interpolate(policy.timeReturnCurve, ratio)),
    effortConfidence,
    [`净时薪 ${formatYuan(hourlyNet)}，为目标时薪的 ${formatPercent(ratio)}`],
  );
}

function unknownReasonFor(economics: Economics): string {
  return economics.flags.includes('zero_hours')
    ? '工时为 0，无法计算时薪'
    : '预算未知，无法计算时薪';
}

export type DimensionsInput<TAnalysis> = {
  analysis: TAnalysis;
  policy: ScoringPolicy;
  economics: Economics;
  targetHourlyCents: number;
};

// §4.2 开发项目的 6 个维度（按展示顺序）
export function developmentDimensions(
  input: DimensionsInput<ProjectAnalysisResult>,
): ScoreDimension[] {
  const { analysis, policy, economics, targetHourlyCents } = input;
  const weights = policy.weights.development;
  const effortConfidence = analysis.estimatedEffort.confidence;
  const unknownReason = unknownReasonFor(economics);
  return [
    llmDimension(
      'commercialValue',
      DEVELOPMENT_DIMENSION_LABELS.commercialValue,
      weights.commercialValue,
      analysis.commercialValue,
      policy,
    ),
    llmDimension(
      'techMatch',
      DEVELOPMENT_DIMENSION_LABELS.techMatch,
      weights.techMatch,
      analysis.techMatch,
      policy,
    ),
    aiEfficiencyDimension(analysis.aiCoverage, effortConfidence, weights.aiEfficiency),
    curveDimension(
      'timeReturn',
      DEVELOPMENT_DIMENSION_LABELS.timeReturn,
      weights.timeReturn,
      economics,
      targetHourlyCents,
      effortConfidence,
      unknownReason,
      policy,
    ),
    llmDimension(
      'requirementClarity',
      DEVELOPMENT_DIMENSION_LABELS.requirementClarity,
      weights.requirementClarity,
      analysis.requirementClarity,
      policy,
    ),
    llmDimension(
      'deliveryRisk',
      DEVELOPMENT_DIMENSION_LABELS.deliveryRisk,
      weights.deliveryRisk,
      analysis.deliveryRisk,
      policy,
    ),
  ];
}

// §4.3 自动化兼职的 5 个维度（按展示顺序）
export function automationDimensions(
  input: DimensionsInput<AutomationAnalysisResult>,
): ScoreDimension[] {
  const { analysis, policy, economics, targetHourlyCents } = input;
  const weights = policy.weights.automation;
  const effortConfidence = analysis.effort.confidence;
  const unknownReason = unknownReasonFor(economics);
  return [
    llmDimension(
      'feasibility',
      AUTOMATION_DIMENSION_LABELS.feasibility,
      weights.feasibility,
      analysis.feasibility,
      policy,
    ),
    curveDimension(
      'incomeSpace',
      AUTOMATION_DIMENSION_LABELS.incomeSpace,
      weights.incomeSpace,
      economics,
      targetHourlyCents,
      effortConfidence,
      unknownReason,
      policy,
    ),
    llmDimension(
      'repeatability',
      AUTOMATION_DIMENSION_LABELS.repeatability,
      weights.repeatability,
      analysis.repeatability,
      policy,
    ),
    llmDimension(
      'humanIntervention',
      AUTOMATION_DIMENSION_LABELS.humanIntervention,
      weights.humanIntervention,
      analysis.humanIntervention,
      policy,
    ),
    llmDimension(
      'complianceRisk',
      AUTOMATION_DIMENSION_LABELS.complianceRisk,
      weights.complianceRisk,
      analysis.complianceRisk,
      policy,
    ),
  ];
}
