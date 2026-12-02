import { describe, expect, it } from 'vitest';

import { aiModeOf, workPeriodOfTags } from './opportunity-display';

// 八戒兼职无发布日期，列表"发布时间"列空值时用"工作日期"标签补位（用户需求 2026-12-01）
describe('workPeriodOfTags', () => {
  it('存在工作日期标签时返回其值', () => {
    expect(workPeriodOfTags(['工作日期:长期', '工作地点:在线'])).toBe('长期');
    expect(workPeriodOfTags(['工作日期:任意日期'])).toBe('任意日期');
  });

  it('无工作日期标签返回 null', () => {
    expect(workPeriodOfTags(['时间自由', '无需经验'])).toBeNull();
    expect(workPeriodOfTags([])).toBeNull();
  });

  it('只有冒号没有值时返回 null', () => {
    expect(workPeriodOfTags(['工作日期:'])).toBeNull();
  });
});

describe('aiModeOf（两种 AI 参与模式，用户需求 2026-12-02）', () => {
  it.each([
    ['automation', '我建AI'],
    ['development', null],
    ['other', null],
    ['unknown', null],
  ])('分类 %s → 模式 %s（我+AI 模式已按用户要求移除）', (category, expected) => {
    expect(aiModeOf(category)).toBe(expected);
  });
});
