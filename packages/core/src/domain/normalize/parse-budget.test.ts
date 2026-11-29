import { describe, expect, it } from 'vitest';

import { parseBudget } from './parse-budget';

describe('parseBudget', () => {
  it.each([
    ['5000', 500000, 500000],
    ['¥5,000', 500000, 500000],
    ['5000-10000', 500000, 1000000],
    ['5千-1万', 500000, 1000000],
    ['1.5万', 1500000, 1500000],
    ['3000元以下', null, 300000],
    ['10000以上', 1000000, null],
    ['面议', null, null],
    ['预算未知', null, null],
  ])('预算为"%s"时 min=%s max=%s', (text, min, max) => {
    const result = parseBudget(text);
    expect(result).toEqual({ minCents: min, maxCents: max, text });
  });

  // T-13：程序员客栈薪资 "￥1-6K/月" 格式，K = 1000 元
  it.each([
    ['￥1-6K/月', 100000, 600000],
    ['3k', 300000, 300000],
  ])('K 单位金额"%s"时 min=%s max=%s', (text, min, max) => {
    const result = parseBudget(text);
    expect(result).toEqual({ minCents: min, maxCents: max, text });
  });
});
