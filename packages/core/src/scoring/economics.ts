import type {
  AutomationAnalysisResult,
  Economics,
  Preference,
  ProjectAnalysisResult,
  ScoringPolicy,
} from '@os/shared';

import { ceilTo } from './math';

// 04-scoring.md §5：收益与报价。中间计算用分（整数）和小时（浮点），纯函数。

export type Budget = { minCents: number | null; maxCents: number | null };

export type EconomicsInput<TAnalysis> = {
  analysis: TAnalysis;
  budget: Budget;
  sourceCode: string;
  preference: Preference;
  policy: ScoringPolicy;
};

// §5.1 预算取值：min 和 max 都有 → 中点；只有一边 → 该边；都没有 → null
export function budgetCents(budget: Budget): number | null {
  const { minCents, maxCents } = budget;
  if (minCents !== null && maxCents !== null) {
    return (minCents + maxCents) / 2;
  }
  if (maxCents !== null) {
    return maxCents;
  }
  return minCents;
}

function formatPercent(rate: number): string {
  return `${Number.parseFloat((rate * 100).toFixed(1))}%`;
}

function feeRateFor(preference: Preference, sourceCode: string): number {
  return preference.platformFeeRates[sourceCode] ?? 0;
}

function targetHourlyYuan(preference: Preference): string {
  return `${Number.parseFloat((preference.targetHourlyCents / 100).toFixed(1))} 元`;
}

function baseAssumptions(preference: Preference, feeRate: number): string[] {
  return [`目标时薪 ${targetHourlyYuan(preference)}`, `平台费率 ${formatPercent(feeRate)}`];
}

function withBudgetAssumption(assumptions: string[], budgetKnown: boolean): string[] {
  return budgetKnown ? assumptions : [...assumptions, '客户预算未知，收益按推荐报价估算'];
}

// §5.2 开发项目
export function scoreDevelopmentEconomics(input: EconomicsInput<ProjectAnalysisResult>): Economics {
  const { analysis, budget, sourceCode, preference, policy } = input;
  const effort = analysis.estimatedEffort;
  const humanHours =
    effort.developmentHours +
    effort.testingHours +
    effort.deploymentHours +
    effort.communicationHours;
  const externalCents = Math.round(analysis.externalCostsCny * 100);
  const uncertainty = (1 - effort.confidence) * policy.uncertaintyBufferMax;
  const bufferedHours = humanHours * (1 + preference.riskBufferRate + uncertainty);
  const feeRate = feeRateFor(preference, sourceCode);
  const rounding = policy.priceRoundingCents;

  const floorCents = ceilTo(
    (humanHours * preference.targetHourlyCents + externalCents) / (1 - feeRate),
    rounding,
  );
  const recommendedCents = ceilTo(
    (bufferedHours * preference.targetHourlyCents + externalCents) / (1 - feeRate),
    rounding,
  );
  // 最终金额先 Math.round（§5）；否则 500000*1.3=650000.0000000001 这类浮点误差
  // 会让 ceilTo 多跳一档
  const highCents = ceilTo(Math.round(recommendedCents * policy.priceHighMultiplier), rounding);

  const budgetValue = budgetCents(budget);
  const budgetKnown = budgetValue !== null;
  const revenueBasisCents = budgetValue ?? recommendedCents;
  const revenueBasisSource = budgetKnown ? 'budget' : 'recommended_price';
  const netIncomeCents = revenueBasisCents * (1 - feeRate) - externalCents;
  const hourlyNetCents = humanHours > 0 ? netIncomeCents / humanHours : null;

  const flags: string[] = [];
  if (budgetValue !== null && budgetValue < floorCents) {
    flags.push('budget_below_floor');
  }
  if (humanHours === 0) {
    flags.push('zero_hours');
  }

  const assumptions = withBudgetAssumption(
    [
      `目标时薪 ${targetHourlyYuan(preference)}，风险缓冲 ${formatPercent(preference.riskBufferRate)}，不确定性缓冲 ${formatPercent(uncertainty)}`,
      `平台费率 ${formatPercent(feeRate)}`,
    ],
    budgetKnown,
  ).concat(analysis.assumptions);

  return {
    currency: 'CNY',
    humanHours,
    bufferedHours,
    externalCostCents: externalCents,
    feeRate,
    revenueBasisCents,
    revenueBasisSource,
    netIncomeCents,
    hourlyNetCents,
    price: { floorCents, recommendedCents, highCents },
    assumptions,
    flags,
  };
}

// §5.3 自动化兼职：不生成报价建议
export function scoreAutomationEconomics(
  input: EconomicsInput<AutomationAnalysisResult>,
): Economics {
  const { analysis, budget, sourceCode, preference } = input;
  const effort = analysis.effort;
  const humanHours = effort.setupHours + effort.humanHoursPerRun * effort.runs;
  const costCents = Math.round(
    (effort.aiCostPerRunCny * effort.runs + analysis.externalCostsCny) * 100,
  );
  const feeRate = feeRateFor(preference, sourceCode);

  const budgetValue = budgetCents(budget);
  const revenueBasisCents = budgetValue;
  const netIncomeCents = budgetValue === null ? null : budgetValue * (1 - feeRate) - costCents;
  const hourlyNetCents =
    netIncomeCents === null || humanHours === 0 ? null : netIncomeCents / humanHours;

  const assumptions = (
    budgetValue === null
      ? [...baseAssumptions(preference, feeRate), '客户预算未知，无法估算实际收益']
      : baseAssumptions(preference, feeRate)
  ).concat(analysis.assumptions);

  return {
    currency: 'CNY',
    humanHours,
    externalCostCents: costCents,
    feeRate,
    revenueBasisCents,
    revenueBasisSource: budgetValue === null ? null : 'budget',
    netIncomeCents,
    hourlyNetCents,
    assumptions,
    flags: [],
  };
}
