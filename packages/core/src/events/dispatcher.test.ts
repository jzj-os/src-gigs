import { describe, expect, it } from 'vitest';

import { retryDelayMs, WEBHOOK_RETRY_MAX_DELAY_MS } from './dispatcher';

// 07-api.md §4：退避时间 = min(2^attempts 分钟, 6 小时)（attempts 为失败后的新值）。

const MINUTE_MS = 60 * 1000;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

describe('retryDelayMs', () => {
  it.each([
    [1, 2 * MINUTE_MS],
    [2, 4 * MINUTE_MS],
    [3, 8 * MINUTE_MS],
    [5, 32 * MINUTE_MS],
    [7, 128 * MINUTE_MS],
  ] as const)('第 %p 次失败后延迟 2^%p 分钟', (attempts, expected) => {
    expect(retryDelayMs(attempts)).toBe(expected);
  });

  it('延迟封顶 6 小时', () => {
    expect(retryDelayMs(12)).toBe(SIX_HOURS_MS);
    expect(WEBHOOK_RETRY_MAX_DELAY_MS).toBe(SIX_HOURS_MS);
  });
});
