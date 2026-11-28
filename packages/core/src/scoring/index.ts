import type {
  AutomationAnalysisResult,
  ComplianceFlag,
  DimensionJudgement,
  Economics,
  Preference,
  ProjectAnalysisResult,
  Recommendation,
  ScoringPolicy,
  ScoreDimension,
  ScoreOutput,
} from '@os/shared';

import { automationDimensions, developmentDimensions } from './dimensions';
import { scoreAutomationEconomics, scoreDevelopmentEconomics, type Budget } from './economics';
import { round2 } from './math';
import { SCORING_CODE_VERSION } from './version';

// 04-scoring.md §6/§7：总分、置信度、推荐等级与一票否决。全部纯函数。

// §6 一票否决：development 的 techMatch 等级 0-1 且置信度 ≥ 0.7
const TECH_MATCH_VETO_MAX_LEVEL = 1;
const TECH_MATCH_VETO_MIN_CONFIDENCE = 0.7;

const CURVE_DIMENSION_LABELS = {
  timeReturn: '时间收益',
  incomeSpace: '收益空间',
} as const;

export type ScoringInput<TAnalysis> = {
  analysis: TAnalysis;
  budget: Budget;
  sourceCode: string;
  preference: Preference;
  policy: ScoringPolicy;
};

function weightedTotal(dims: readonly ScoreDimension[]): number {
  const totalWeight = dims.reduce((sum, d) => sum + d.weight, 0);
  if (totalWeight <= 0) {
    return 0;
  }
  return Math.round(dims.reduce((sum, d) => sum + d.weight * d.score, 0) / totalWeight);
}

function weightedConfidence(dims: readonly ScoreDimension[]): number {
  const totalWeight = dims.reduce((sum, d) => sum + d.weight, 0);
  if (totalWeight <= 0) {
    return 0;
  }
  return round2(dims.reduce((sum, d) => sum + d.weight * d.confidence, 0) / totalWeight);
}

function complianceVetoReason(flags: readonly ComplianceFlag[]): string | null {
  return flags.length > 0 ? `合规红线：${flags.join('、')}` : null;
}

function techMatchVetoReason(techMatch: DimensionJudgement): string | null {
  const { level, confidence } = techMatch;
  if (
    level !== null &&
    level <= TECH_MATCH_VETO_MAX_LEVEL &&
    confidence >= TECH_MATCH_VETO_MIN_CONFIDENCE
  ) {
    return `技术匹配度过低（等级 ${level}，置信度 ${round2(confidence)}）`;
  }
  return null;
}

function recommendationFor(
  totalScore: number,
  confidence: number,
  policy: ScoringPolicy,
  vetoReasons: readonly string[],
): Recommendation {
  if (vetoReasons.length > 0) {
    return 'no';
  }
  const { strongYes, yes, maybe } = policy.recommendation;
  if (totalScore >= strongYes.minScore && confidence >= strongYes.minConfidence) {
    return 'strong_yes';
  }
  if (totalScore >= yes.minScore) {
    return 'yes';
  }
  return totalScore >= maybe.minScore ? 'maybe' : 'no';
}

// unknown 曲线维度的扣分说明（§6 penalties，如"预算未知：时间收益按保守分 40 计"）
function curvePenalty(
  dims: readonly ScoreDimension[],
  key: 'timeReturn' | 'incomeSpace',
  policy: ScoringPolicy,
): string | null {
  const dim = dims.find((d) => d.key === key);
  if (dim === undefined || !dim.unknown) {
    return null;
  }
  const isZeroHours = (dim.evidence[0] ?? '').includes('工时为 0');
  const prefix = isZeroHours ? '工时为 0' : '预算未知';
  const label = CURVE_DIMENSION_LABELS[key];
  return `${prefix}：${label}按保守分 ${policy.unknownDimensionScore} 计`;
}

function assembleOutput(input: {
  category: 'development' | 'automation';
  dims: ScoreDimension[];
  missingInformation: string[];
  vetoReasons: string[];
  penalties: string[];
  economics: Economics;
  policy: ScoringPolicy;
}): ScoreOutput {
  const totalScore = weightedTotal(input.dims);
  const confidence = weightedConfidence(input.dims);
  return {
    totalScore,
    confidence,
    recommendation: recommendationFor(totalScore, confidence, input.policy, input.vetoReasons),
    breakdown: {
      category: input.category,
      dimensions: input.dims,
      unknownCount: input.dims.filter((d) => d.unknown).length,
      missingInformation: input.missingInformation,
      vetoReasons: input.vetoReasons,
      penalties: input.penalties,
    },
    economics: input.economics,
    scoringVersion: SCORING_CODE_VERSION,
  };
}

// §7：开发项目评分
export function scoreDevelopment(input: ScoringInput<ProjectAnalysisResult>): ScoreOutput {
  const { analysis, policy, preference } = input;
  const economics = scoreDevelopmentEconomics(input);
  const dims = developmentDimensions({
    analysis,
    policy,
    economics,
    targetHourlyCents: preference.targetHourlyCents,
  });
  const vetoReasons = [
    complianceVetoReason(analysis.complianceFlags),
    techMatchVetoReason(analysis.techMatch),
  ].filter((reason): reason is string => reason !== null);
  const penalty = curvePenalty(dims, 'timeReturn', policy);
  return assembleOutput({
    category: 'development',
    dims,
    missingInformation: analysis.missingInformation,
    vetoReasons,
    penalties: penalty === null ? [] : [penalty],
    economics,
    policy,
  });
}

// §7：自动化兼职评分
export function scoreAutomation(input: ScoringInput<AutomationAnalysisResult>): ScoreOutput {
  const { analysis, policy, preference } = input;
  const economics = scoreAutomationEconomics(input);
  const dims = automationDimensions({
    analysis,
    policy,
    economics,
    targetHourlyCents: preference.targetHourlyCents,
  });
  const vetoReasons = [complianceVetoReason(analysis.complianceFlags)].filter(
    (reason): reason is string => reason !== null,
  );
  const penalty = curvePenalty(dims, 'incomeSpace', policy);
  return assembleOutput({
    category: 'automation',
    dims,
    missingInformation: analysis.missingInformation,
    vetoReasons,
    penalties: penalty === null ? [] : [penalty],
    economics,
    policy,
  });
}
