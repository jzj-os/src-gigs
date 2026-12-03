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

// 列表入口：硬刷新时 query 参数必须保留，整页加载不带 query 会变成推荐流
export const BOSS_ZHIPIN_LIST_URL =
  'https://www.zhipin.com/web/geek/jobs?city=101020100&query=兼职';
