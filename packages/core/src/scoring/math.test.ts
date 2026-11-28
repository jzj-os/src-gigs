import { describe, expect, it } from 'vitest';

import { ceilTo, interpolate, round2 } from './math';

// 04-scoring.md §3 默认时间收益曲线：时薪/目标时薪 → 分数
const CURVE: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.5, 25],
  [1, 75],
  [1.5, 100],
];

describe('interpolate', () => {
  it('曲线为空时抛出 RangeError', () => {
    expect(() => interpolate([], 1)).toThrow(RangeError);
  });

  it('在两个锚点之间线性插值（时薪比 0.75 → 50）', () => {
    expect(interpolate(CURVE, 0.75)).toBe(50);
  });

  it('位于 1 与 1.5 之间时插值（1.25 → 87.5）', () => {
    expect(interpolate(CURVE, 1.25)).toBe(87.5);
  });

  it('命中锚点时返回锚点值', () => {
    expect(interpolate(CURVE, 0)).toBe(0);
    expect(interpolate(CURVE, 0.5)).toBe(25);
    expect(interpolate(CURVE, 1)).toBe(75);
    expect(interpolate(CURVE, 1.5)).toBe(100);
  });

  it('低于范围取最小端点值', () => {
    expect(interpolate(CURVE, -1)).toBe(0);
  });

  it('超出范围取最大端点值（时薪比 3.0 → 100）', () => {
    expect(interpolate(CURVE, 3)).toBe(100);
  });
});

describe('ceilTo', () => {
  it.each([
    [123456, 10000, 130000], // 04-scoring.md §9
    [130000, 10000, 130000], // 已是整数倍不变
    [10001, 10000, 20000],
    [0, 10000, 0],
    [12345, 1, 12345], // step=1 不变
    [999, 500, 1000],
  ])('ceilTo(%d, %d) = %d（向上取整到 step 的整数倍）', (cents, step, expected) => {
    expect(ceilTo(cents, step)).toBe(expected);
  });
});

describe('round2', () => {
  it('保留两位小数', () => {
    expect(round2(0.7 * 0.3 + 0.9 * 0.7)).toBeCloseTo(0.84, 10);
    expect(round2(123.456)).toBe(123.46);
    expect(round2(1)).toBe(1);
  });
});
