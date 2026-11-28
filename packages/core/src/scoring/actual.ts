import type { OpportunityExecution } from '../db/opportunity-detail';

// 04-scoring.md §8：实际收益（复盘）纯函数。
// actualNet      = contractCents - platformFeeCents - toolCostCents - otherCostCents
// actualHourly   = actualHours > 0 ? actualNet / actualHours : null
// hoursDeviation = (actualHours - estimatedHumanHours) / estimatedHumanHours

export interface ActualResult {
  readonly actualNetCents: number | null;
  readonly actualHourlyCents: number | null;
  readonly hoursDeviation: number | null;
}

export function computeActual(
  execution: Pick<
    OpportunityExecution,
    'contractCents' | 'platformFeeCents' | 'toolCostCents' | 'otherCostCents' | 'actualHours'
  >,
  estimatedHumanHours: number | null,
): ActualResult {
  const { contractCents, platformFeeCents, toolCostCents, otherCostCents, actualHours } = execution;
  const actualNetCents =
    contractCents === null
      ? null
      : contractCents - platformFeeCents - toolCostCents - otherCostCents;
  const actualHourlyCents =
    actualHours === null || actualHours <= 0 || actualNetCents === null
      ? null
      : actualNetCents / actualHours;
  const hoursDeviation =
    actualHours === null || estimatedHumanHours === null || estimatedHumanHours <= 0
      ? null
      : (actualHours - estimatedHumanHours) / estimatedHumanHours;
  return { actualNetCents, actualHourlyCents, hoursDeviation };
}
