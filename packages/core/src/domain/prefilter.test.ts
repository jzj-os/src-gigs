import { describe, expect, it } from 'vitest';

import { PreferenceSchema, type Preference } from '@os/shared';

import type { NormalizedOpportunity } from '@os/shared';

import { prefilter } from './prefilter';

// 2026-11-28 12:00 Asia/Shanghai
const NOW = new Date('2026-11-28T04:00:00.000Z');

export function makeNormalized(
  overrides: Partial<NormalizedOpportunity> = {},
): NormalizedOpportunity {
  return {
    externalId: 'ext-1',
    sourceUrl: 'https://example.com/order/1',
    title: '为企业搭建客户管理平台',
    description: '需要 TypeScript 与 React 经验',
    detailText: null,
    budgetMinCents: 100000,
    budgetMaxCents: 200000,
    budgetText: '1000-2000元',
    durationDays: 30,
    publishedAt: null,
    deadlineAt: new Date('2026-12-15T00:00:00.000Z'),
    tags: [],
    sourceClosed: false,
    ...overrides,
  };
}

const pref: Preference = PreferenceSchema.parse({});

describe('prefilter', () => {
  it('未被排除且分类不确定时返回双 null', () => {
    expect(prefilter(makeNormalized(), pref, NOW)).toEqual({
      excludedReason: null,
      ruleCategory: null,
    });
  });

  it('截止时间早于 now 时排除为 expired', () => {
    const result = prefilter(
      makeNormalized({ deadlineAt: new Date('2026-11-28T00:00:00.000Z') }),
      pref,
      NOW,
    );
    expect(result.excludedReason).toBe('expired');
  });

  it('无截止时间不排除', () => {
    expect(prefilter(makeNormalized({ deadlineAt: null }), pref, NOW).excludedReason).toBeNull();
  });

  it('标题命中排除关键词时排除为 excluded_keyword', () => {
    const result = prefilter(makeNormalized({ title: '招聘刷单人员' }), pref, NOW);
    expect(result.excludedReason).toBe('excluded_keyword');
  });

  it('描述命中排除关键词（忽略大小写）时排除', () => {
    const result = prefilter(
      makeNormalized({ description: '需要破解某软件的 license' }),
      pref,
      NOW,
    );
    expect(result.excludedReason).toBe('excluded_keyword');
  });

  it('预算上限低于偏好最低预算时排除为 budget_below_min', () => {
    const result = prefilter(makeNormalized({ budgetMaxCents: 50000 }), pref, NOW);
    expect(result.excludedReason).toBe('budget_below_min');
  });

  // boss_zhipin 兼职大量是时薪制（"200-400元/时"），时薪数值远小于项目制
  // 预算下限（¥1000），按最低预算比较会把高时薪好活全部误杀——时薪制改按
  // 目标时薪（preference.targetHourlyCents）比较
  it('时薪制预算上限低于目标时薪时排除为 budget_below_min', () => {
    const result = prefilter(
      makeNormalized({
        budgetMinCents: 2000,
        budgetMaxCents: 3000,
        budgetText: '20-30元/时',
      }),
      pref,
      NOW,
    );
    expect(result.excludedReason).toBe('budget_below_min');
  });

  it('时薪制预算上限达到目标时薪时不误杀（不按最低预算比较）', () => {
    const result = prefilter(
      makeNormalized({
        budgetMinCents: 20000,
        budgetMaxCents: 40000,
        budgetText: '200-400元/时',
      }),
      pref,
      NOW,
    );
    expect(result.excludedReason).toBeNull();
  });

  it('预算上限为 null 时不触发预算排除', () => {
    expect(
      prefilter(makeNormalized({ budgetMaxCents: null }), pref, NOW).excludedReason,
    ).toBeNull();
  });

  it('来源已关闭时排除为 source_closed', () => {
    const result = prefilter(makeNormalized({ sourceClosed: true }), pref, NOW);
    expect(result.excludedReason).toBe('source_closed');
  });

  it('排除规则按顺序命中即停：expired 优先于 excluded_keyword', () => {
    const result = prefilter(
      makeNormalized({ deadlineAt: new Date('2026-11-01T00:00:00.000Z'), title: '刷单任务' }),
      pref,
      NOW,
    );
    expect(result.excludedReason).toBe('expired');
  });

  it('开发关键词命中 ≥2 且自动化命中 0 时分类为 development', () => {
    const result = prefilter(
      makeNormalized({ description: '需要开发小程序和后台接口' }),
      pref,
      NOW,
    );
    expect(result).toEqual({ excludedReason: null, ruleCategory: 'development' });
  });

  it('自动化关键词命中 ≥2 且开发命中 0 时分类为 automation', () => {
    const result = prefilter(
      makeNormalized({
        title: '数据整理与报表制作',
        description: '把表格内容批量处理',
      }),
      pref,
      NOW,
    );
    expect(result).toEqual({ excludedReason: null, ruleCategory: 'automation' });
  });

  it('命中不足 2 个或双方都有命中时返回 null 交给 LLM', () => {
    expect(
      prefilter(makeNormalized({ description: '需要开发' }), pref, NOW).ruleCategory,
    ).toBeNull();
    expect(
      prefilter(makeNormalized({ description: '开发一个报表系统，同时整理 Excel 数据' }), pref, NOW)
        .ruleCategory,
    ).toBeNull();
  });

  it('被排除时不返回规则分类（命中即停）', () => {
    const result = prefilter(
      makeNormalized({
        sourceClosed: true,
        description: '需要开发小程序和后台接口',
      }),
      pref,
      NOW,
    );
    expect(result).toEqual({ excludedReason: 'source_closed', ruleCategory: null });
  });
});
