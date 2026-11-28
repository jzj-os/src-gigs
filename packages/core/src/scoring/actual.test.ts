import { describe, expect, it } from 'vitest';

import { computeActual } from './actual';

// 04-scoring.md §8：实际收益纯函数
describe('computeActual', () => {
  const base = {
    contractCents: 1000000,
    platformFeeCents: 100000,
    toolCostCents: 10000,
    otherCostCents: 0,
    actualHours: 5,
  };

  it('actualNet = 合同额 - 平台费 - 工具费 - 其他费用', () => {
    const result = computeActual(base, 10);
    expect(result.actualNetCents).toBe(890000);
  });

  it('actualHourly = actualNet / actualHours', () => {
    const result = computeActual(base, 10);
    expect(result.actualHourlyCents).toBe(178000);
  });

  it('hoursDeviation = (actualHours - estimatedHumanHours) / estimatedHumanHours', () => {
    expect(computeActual(base, 10).hoursDeviation).toBe(-0.5);
    expect(computeActual({ ...base, actualHours: 15 }, 10).hoursDeviation).toBe(0.5);
  });

  it('未填合同额时 actualNet 与 actualHourly 为 null，hoursDeviation 仍可计算', () => {
    const result = computeActual({ ...base, contractCents: null }, 10);
    expect(result.actualNetCents).toBeNull();
    expect(result.actualHourlyCents).toBeNull();
    expect(result.hoursDeviation).toBe(-0.5);
  });

  it.each([
    ['actualHours 为 null', { ...base, actualHours: null }],
    ['actualHours 为 0', { ...base, actualHours: 0 }],
    ['actualHours 为负', { ...base, actualHours: -1 }],
  ])('%s 时 actualHourly 为 null', (_name, execution) => {
    expect(computeActual(execution, 10).actualHourlyCents).toBeNull();
  });

  it.each([
    ['无接单前评分', null],
    ['estimatedHumanHours 为 0', 0],
  ])('%s 时 hoursDeviation 为 null', (_name, estimated) => {
    expect(computeActual(base, estimated).hoursDeviation).toBeNull();
  });

  it('actualHours 为 null 时 hoursDeviation 为 null', () => {
    expect(computeActual({ ...base, actualHours: null }, 10).hoursDeviation).toBeNull();
  });
});
