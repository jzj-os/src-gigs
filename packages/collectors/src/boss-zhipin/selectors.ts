// Boss直聘（www.zhipin.com）页面的 CSS 选择器常量（与
// fixtures/boss_zhipin/list-jianzhi.html、detail-jobinfo.json 快照配套，
// 2026-12 抓取的真实兼职列表页）。
export const BOSS_ZHIPIN_SELECTORS = {
  // 列表页职位卡片
  listItemCard: 'li.job-card-box',
  // isLoggedIn 的快速判断用
  listItemCardPattern: /class="job-card-box"/,
  // 列表页：卡片内必须点击 a.job-name 才触发详情面板（点 li 中心不触发）
  listItemTitle: 'a.job-name',
  listItemTag: 'ul.tag-list li',
  listBossName: '.boss-name',
  listCompanyLocation: '.company-location',
  // 详情面板：点击 a.job-name 后由页面 JS 打开
  detailPanel: '.job-detail-container',
} as const;

// 列表入口基址：仅用于拼接关键词搜索 URL（buildKeywordSearchUrl）。
// 2026-12-03 用户决定：不再抓裸 URL（推荐流）也不点击"兼职"期望 tab——
// 只用关键词搜索（搜索页是稳定结果，命中技术岗，风控面更小）。
export const BOSS_ZHIPIN_LIST_URL = 'https://www.zhipin.com/web/geek/jobs';

// 关键词搜索页（?query=…）：整页加载参数保留（2026-12-03 真机验证），
// 搜索本身已过滤到技术岗，不再点击"兼职"期望 tab（tab 是期望切换，
// 在关键词页点击会改变过滤状态）。
export function isKeywordSearchUrl(url: string): boolean {
  try {
    const query = new URL(url).searchParams.get('query');
    return query !== null && query.trim() !== '';
  } catch {
    return false;
  }
}

// 关键词搜索列表（用户指定 2026-12-03）。seed 的 listUrls 引用此定义。
export const BOSS_ZHIPIN_KEYWORDS = [
  '兼职 算法工程师',
  '兼职 全栈工程师',
  '兼职 Python',
  '兼职 Agent开发',
  '兼职 技术合伙人',
  '兼职 技术顾问',
  '兼职 IT技术支持',
] as const;

export function buildKeywordSearchUrl(keyword: string): string {
  return `${BOSS_ZHIPIN_LIST_URL}?query=${encodeURIComponent(keyword)}`;
}
