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
  // 顶部"兼职"期望 tab：客户端状态过滤（无 URL），点击后列表替换为
  // 用户求职期望匹配的兼职（AI/软件类），非泛关键词搜索的店员/客服类
  partTimeExpectTab: 'div.part-time-expect',
} as const;

// 列表入口：裸 jobs URL。加载后由 afterListReady 点击"兼职"期望 tab
//（期望匹配的是用户画像里的 AI/软件类兼职；泛"兼职"关键词搜索命中的
// 是店员/客服类兼职，全部会被分类淘汰）。裸 URL 整页加载落在推荐流，
// tab 是纯客户端状态，必须每次加载后重新点击。
export const BOSS_ZHIPIN_LIST_URL = 'https://www.zhipin.com/web/geek/jobs';
