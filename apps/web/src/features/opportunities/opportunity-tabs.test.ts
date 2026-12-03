import { describe, expect, it } from 'vitest';

import { activeTabKey, findTab, OPPORTUNITY_TABS } from './opportunity-tabs';

describe('商机聚合 tab（按来源区分任务类型）', () => {
  it('定义四个 tab：全部、客栈任务、八戒兼职、Boss直聘兼职', () => {
    expect(OPPORTUNITY_TABS.map((tab) => tab.key)).toEqual([
      'all',
      'proginn',
      'zbj-jianzhi',
      'boss-zhipin',
    ]);
  });

  it.each([
    [[], 'all'],
    [['programmer_inn'], 'proginn'],
    [['zbj_jianzhi'], 'zbj-jianzhi'],
    [['boss_zhipin'], 'boss-zhipin'],
  ])('来源 %j 对应 tab %s', (source, expected) => {
    expect(activeTabKey(source)).toBe(expected);
  });

  it('组合选择或未知来源时没有 tab 高亮（返回 null）', () => {
    expect(activeTabKey(['programmer_inn', 'zbj'])).toBeNull();
    expect(activeTabKey(['manual'])).toBeNull();
    expect(activeTabKey(['zbj'])).toBeNull();
  });

  it('按 key 能找到 tab', () => {
    expect(findTab('zbj-jianzhi')?.sources).toEqual(['zbj_jianzhi']);
    expect(findTab('not-exist')).toBeNull();
    expect(findTab('zbj-dev')).toBeNull();
  });

  it('八戒兼职 tab 已正式接入（不再标记待接入）', () => {
    expect(findTab('zbj-jianzhi')?.pending).toBe(false);
    expect(findTab('all')?.pending).toBe(false);
  });
});
