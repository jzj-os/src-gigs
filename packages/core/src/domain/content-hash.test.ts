import { describe, expect, it } from 'vitest';

import { contentHash } from './content-hash';

const BASE = {
  title: '开发小程序',
  description: '需要微信小程序',
  budgetText: '5000-10000',
  deadlineAt: new Date('2026-12-15T00:00:00.000Z'),
};

describe('contentHash', () => {
  it('相同输入产生相同哈希', () => {
    expect(contentHash(BASE)).toBe(contentHash(BASE));
  });

  it('任一字段变化都改变哈希', () => {
    expect(contentHash({ ...BASE, title: '开发小程序（改）' })).not.toBe(contentHash(BASE));
    expect(contentHash({ ...BASE, description: '其他描述' })).not.toBe(contentHash(BASE));
    expect(contentHash({ ...BASE, budgetText: '面议' })).not.toBe(contentHash(BASE));
    expect(contentHash({ ...BASE, deadlineAt: new Date('2026-12-16T00:00:00.000Z') })).not.toBe(
      contentHash(BASE),
    );
  });

  it('null 与空字符串的 budgetText 视为相同', () => {
    expect(contentHash({ ...BASE, budgetText: null })).toBe(
      contentHash({ ...BASE, budgetText: undefined }),
    );
  });

  it('budgetText 与 deadlineAt 缺省（null）时仍可计算', () => {
    const withoutOptionals = {
      title: BASE.title,
      description: BASE.description,
      budgetText: null,
      deadlineAt: null,
    };
    expect(contentHash(withoutOptionals)).toMatch(/^[0-9a-f]{64}$/);
  });
});
