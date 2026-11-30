// 八戒兼职（jianzhi.zbj.com）页面的 CSS 选择器常量（与 2026-11 抓取的
// fixtures/zbj_jianzhi/sample-*.html 快照配套）。
export const ZBJ_JIANZHI_SELECTORS = {
  // 列表页职位卡片（含结构异常卡片，用于结构异常计数）
  listItemCard: '.job-card',
  // isLoggedIn 的快速判断用
  listItemCardPattern: /class="job-card"/,
  // 列表页
  listItemTitle: 'a.job-title',
  listItemSalary: '.job-salary',
  listItemTag: '.job-tags .tag',
  // 详情页
  detailTitle: '.position-title',
  detailPrice: '.price-section .price',
  detailTags: '.tags-row .tag span',
  detailDescription: '.section-content',
  detailContent: '.main-content',
  detailCompany: '.recruiter-info .company-name',
} as const;
