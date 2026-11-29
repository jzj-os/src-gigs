import { describe, expect, it } from 'vitest';

import { formatMoney, formatMoneyRange, formatRate } from './format';

describe('formatMoney', () => {
  it('分转元并加千分位前缀 ¥', () => {
    expect(formatMoney(1200000)).toBe('¥12,000');
  });

  it('非整元保留两位小数', () => {
    expect(formatMoney(12345)).toBe('¥123.45');
  });

  it('0 分显示 ¥0', () => {
    expect(formatMoney(0)).toBe('¥0');
  });

  it('null/undefined 显示"未知"', () => {
    expect(formatMoney(null)).toBe('未知');
    expect(formatMoney(undefined)).toBe('未知');
  });
});

describe('formatMoneyRange', () => {
  it('区间只带一个 ¥ 前缀（¥5,000–10,000）', () => {
    expect(formatMoneyRange(500000, 1000000)).toBe('¥5,000–10,000');
  });

  it('只有下限显示"起"', () => {
    expect(formatMoneyRange(500000, null)).toBe('¥5,000 起');
  });

  it('只有上限显示"≤"', () => {
    expect(formatMoneyRange(null, 1000000)).toBe('≤ ¥10,000');
  });

  it('都是 null 时显示 budgetText 或"未知"', () => {
    expect(formatMoneyRange(null, null, '预算面议')).toBe('预算面议');
    expect(formatMoneyRange(null, null)).toBe('未知');
  });
});

describe('formatRate', () => {
  it('比值显示为带一位小数的百分比', () => {
    expect(formatRate(0.5)).toBe('50.0%');
    expect(formatRate(1)).toBe('100.0%');
  });

  it('0 显示为 0.0%', () => {
    expect(formatRate(0)).toBe('0.0%');
  });

  it('null 显示为 —', () => {
    expect(formatRate(null)).toBe('—');
  });
});
