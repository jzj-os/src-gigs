import type { NormalizedOpportunity } from '@os/shared';

// 手动录入的测试输入：externalId 为 null，sourceClosed 恒为 false
export function makeNormalizedOpportunity(
  overrides: Partial<NormalizedOpportunity> = {},
): NormalizedOpportunity {
  return {
    externalId: null,
    sourceUrl: 'https://example.com/order/1',
    title: '为企业搭建客户管理平台',
    description: '需要 TypeScript 与 React 经验',
    detailText: null,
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
