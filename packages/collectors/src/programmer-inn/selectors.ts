// T-13：程序员客栈兼职招聘页面的 CSS 选择器常量（与 2026-11 抓取的
// fixtures/programmer_inn/sample-*.html 快照配套）。
export const PROGRAMMER_INN_SELECTORS = {
  // 列表页职位卡片（含无 href 的异常卡片，用于结构异常计数）
  listItemCard: 'a.cell',
  // 列表页职位卡片（isLoggedIn 的快速判断用）
  listItemCardPattern: /<a[^>]+class="cell"/,
  // 列表页
  listItem: 'a.cell[href^="/d/"]',
  listItemTitle: '.topArea .left',
  listItemBudget: '.topArea .right',
  listItemTag: '.labelList .label p',
  listItemBottomArea: 'div.bottomArea',
  listItemPublished: '.publishTime',
  // 详情页
  detailTitle: '.jobTitle',
  detailBudget: '.jobPrice',
  detailExperience: '.workTime span',
  detailPublished: '.publishUser .publishTime span',
  detailDescription: '.desc .descValue',
  detailContent: '.contentArea',
  detailCompany: '.companyInfoArea .ctitle',
  detailSubmitButton: '.btn.submitNow',
} as const;
