import { describe, expect, it } from 'vitest';

import { createSessionValue, isSessionValid, passwordMatches, SESSION_TTL_DAYS } from './session';

describe('session 值', () => {
  it('内容是过期时间戳的 ISO 字符串', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const value = createSessionValue(now);

    expect(new Date(value).getTime()).toBe(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  });

  it('未过期的 session 有效', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const value = createSessionValue(now);

    expect(isSessionValid(value, new Date('2026-01-10T00:00:00Z'))).toBe(true);
  });

  it('过期的 session 无效', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const value = createSessionValue(now);

    expect(isSessionValid(value, new Date('2026-01-20T00:00:00Z'))).toBe(false);
  });

  it('不是时间戳的值无效', () => {
    expect(isSessionValid('garbage', new Date())).toBe(false);
  });
});

describe('passwordMatches（常量时间比较）', () => {
  it('相同密码返回 true', () => {
    expect(passwordMatches('correct-horse', 'correct-horse')).toBe(true);
  });

  it('不同密码返回 false', () => {
    expect(passwordMatches('correct-horse', 'wrong')).toBe(false);
  });

  it('空字符串与任何非空密码不匹配', () => {
    expect(passwordMatches('', '')).toBe(true);
    expect(passwordMatches('', 'x')).toBe(false);
  });
});
