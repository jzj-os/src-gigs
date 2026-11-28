import { describe, expect, it } from 'vitest';

import { parseDuration } from './parse-duration';

describe('parseDuration', () => {
  it.each([
    ['7天', 7],
    ['7 日', 7],
    ['2周', 14],
    ['3星期', 21],
    ['1个月', 30],
    ['2个月', 60],
    ['工期面议', null],
    ['', null],
  ])('工期"%s"解析为 %s 天', (text, expected) => {
    expect(parseDuration(text)).toBe(expected);
  });
});
