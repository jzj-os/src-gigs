import { describe, expect, it } from 'vitest';

import { uuidv7 } from './uuid-v7';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidv7', () => {
  it('生成符合 UUIDv7 格式（版本 7、variant 10xx）的字符串', () => {
    expect(uuidv7()).toMatch(UUID_PATTERN);
  });

  it('同一毫秒内生成的 id 唯一', () => {
    const ids = Array.from({ length: 100 }, () => uuidv7());
    expect(new Set(ids).size).toBe(100);
  });

  it('按时间有序：更晚毫秒生成的 id 字符串比较更大', () => {
    const first = uuidv7(new Date(1700000000000));
    const second = uuidv7(new Date(1700000000005));
    expect(second > first).toBe(true);
  });

  it('前 48 位编码生成时刻的 unix 毫秒', () => {
    const before = Date.now();
    const id = uuidv7();
    const after = Date.now();
    const ms = Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16);
    expect(ms).toBeGreaterThanOrEqual(before);
    expect(ms).toBeLessThanOrEqual(after);
  });
});
