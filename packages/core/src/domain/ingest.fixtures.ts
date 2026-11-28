import type { NormalizedOpportunity } from '@os/shared';

// 采集项测试输入。随机 externalId/url，保证默认互不冲突。
export function makeCollectedItem(
  overrides: Partial<NormalizedOpportunity> = {},
): NormalizedOpportunity {
  return {
    externalId: `ext-${Math.random().toString(36).slice(2, 8)}`,
    sourceUrl: `https://example.com/order/${Math.random().toString(36).slice(2, 8)}`,
    title: '为企业搭建客户管理平台',
    description: '需要 TypeScript 与 React 经验',
    detailText: '详情正文',
    budgetMinCents: 100000,
    budgetMaxCents: 200000,
    budgetText: '5000-10000',
    durationDays: 30,
    publishedAt: null,
    deadlineAt: new Date('2026-12-15T00:00:00.000Z'),
    tags: [],
    sourceClosed: false,
    ...overrides,
  };
}
