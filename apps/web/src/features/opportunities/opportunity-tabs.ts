// 商机列表聚合 tab：按来源区分任务类型（用户需求 2026-11-29）。
// 客栈任务 = programmer_inn 兼职/职位；
// 八戒兼职 = jianzhi.zbj.com（zbj_jianzhi）；
// Boss直聘兼职 = www.zhipin.com（boss_zhipin，2026-12-03 接入）。
// 八戒开发（zbj 需求大厅）已放弃并删除（2026-11-30）。
export interface OpportunityTab {
  readonly key: string;
  readonly label: string;
  readonly sources: readonly string[];
  readonly pending: boolean;
}

export const OPPORTUNITY_TABS: readonly OpportunityTab[] = [
  { key: 'all', label: '全部', sources: [], pending: false },
  { key: 'proginn', label: '客栈任务', sources: ['programmer_inn'], pending: false },
  { key: 'zbj-jianzhi', label: '八戒兼职', sources: ['zbj_jianzhi'], pending: false },
  { key: 'boss-zhipin', label: 'Boss直聘兼职', sources: ['boss_zhipin'], pending: false },
];

export type OpportunityTabKey = (typeof OPPORTUNITY_TABS)[number]['key'];

/** 当前筛选来源对应的 tab；单一精确匹配返回该 tab，组合/未知选择返回 null（无高亮） */
export function activeTabKey(source: readonly string[]): OpportunityTabKey | null {
  if (source.length !== 1) {
    return source.length === 0 ? 'all' : null;
  }
  const tab = OPPORTUNITY_TABS.find((entry) => entry.sources[0] === source[0]);
  return (tab?.key ?? null) as OpportunityTabKey | null;
}

export function findTab(key: string): OpportunityTab | null {
  return OPPORTUNITY_TABS.find((tab) => tab.key === key) ?? null;
}
