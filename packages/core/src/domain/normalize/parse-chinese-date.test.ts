import { describe, expect, it } from 'vitest';

import { parseChineseDate } from './parse-chinese-date';

// 2026-11-28 12:00 Asia/Shanghai
const NOW = new Date('2026-11-28T04:00:00Z');

describe('parseChineseDate', () => {
  it('"2026-11-28" 解析为当天零点（Asia/Shanghai）', () => {
    expect(parseChineseDate('2026-11-28', NOW)).toEqual(new Date('2026-11-27T16:00:00.000Z'));
  });

  it('"11-28" 补当前年份', () => {
    expect(parseChineseDate('11-28', NOW)).toEqual(new Date('2026-11-27T16:00:00.000Z'));
  });

  it('"12-01" 补年后晚于 now 时取上一年', () => {
    expect(parseChineseDate('12-01', NOW)).toEqual(new Date('2025-11-30T16:00:00.000Z'));
  });

  it('"3天前" 为 now 减 3 天', () => {
    expect(parseChineseDate('3天前', NOW)).toEqual(new Date('2026-11-25T04:00:00.000Z'));
  });

  it('"昨天 14:00" 为昨天 14 点（Asia/Shanghai）', () => {
    expect(parseChineseDate('昨天 14:00', NOW)).toEqual(new Date('2026-11-27T06:00:00.000Z'));
  });

  it('"刚刚" 为 now', () => {
    expect(parseChineseDate('刚刚', NOW)).toEqual(NOW);
  });

  it('"2026-11-28 14:00" 带时间解析', () => {
    expect(parseChineseDate('2026-11-28 14:00', NOW)).toEqual(new Date('2026-11-28T06:00:00.000Z'));
  });

  it.each(['不知道', '', '2026/13/40'])('无法解析"%s"时返回 null', (text) => {
    expect(parseChineseDate(text, NOW)).toBeNull();
  });
});
