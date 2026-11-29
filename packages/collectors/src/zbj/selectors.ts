// T-17：猪八戒网需求大厅与需求详情页选择器。
// 提取自 2026-11 抓取的真实页面（fixtures/zbj/sample-*.html 为脱敏采样）。
export const ZBJ_SELECTORS = {
  // 列表页卡片
  listItem: '.card-item-single',
  itemLink: 'a[href]',
  itemTitle: '.task-names',
  itemBudget: '.total-money',
  itemStatus: '.status-box',
  itemMark: '.mark-text span',
  itemPayType: '.bottom-ticket > div:last-child',
  itemLabel: '.single-label',
  // 详情页
  detailTitle: '.really-title',
  detailStatus: '.title-label-item',
  detailPayType: '.title-label-box .text-title',
  detailRows: '.base-info-row',
  rowTitle: '.base-info-title',
  rowValue: '.base-info-value',
  rowContentValue: '.base-info-value .base-info-content',
  detailInfoItems: '.detail-info-item',
  infoItemTitle: '.detail-info-title',
  infoItemValue: '.detail-info-value',
  // 详情主体容器
  detailMain: '.content-main',
} as const;
