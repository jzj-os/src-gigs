import { describe, expect, it } from 'vitest';

import { formatAbsoluteTime, formatRelativeTime } from './time';

const NOW = new Date('2026-11-29T12:00:00+08:00');

describe('formatRelativeTime', () => {
  it.each([
    [new Date('2026-11-29T11:59:40+08:00'), '刚刚'],
    [new Date('2026-11-29T11:30:00+08:00'), '30 分钟前'],
    [new Date('2026-11-29T09:00:00+08:00'), '3 小时前'],
    [new Date('2026-11-27T12:00:00+08:00'), '2 天前'],
    [new Date('2026-10-31T12:00:00+08:00'), '29 天前'],
  ])('%s → %s', (date, expected) => {
    expect(formatRelativeTime(date, NOW)).toBe(expected);
  });

  it('超过 30 天显示绝对日期', () => {
    expect(formatRelativeTime(new Date('2026-10-01T12:00:00+08:00'), NOW)).toBe('2026-10-01');
  });

  it('null 显示 —', () => {
    expect(formatRelativeTime(null, NOW)).toBe('—');
  });
});

describe('formatAbsoluteTime', () => {
  it('按 Asia/Shanghai 显示绝对时间', () => {
    expect(formatAbsoluteTime(new Date('2026-11-29T04:00:00Z'), NOW)).toBe('2026-11-29 12:00');
  });

  it('null 显示 —', () => {
    expect(formatAbsoluteTime(null, NOW)).toBe('—');
  });
});
