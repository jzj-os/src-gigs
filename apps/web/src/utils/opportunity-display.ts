// 商机列表展示辅助（2026-12-01）：
// 八戒兼职岗位没有平台发布日期，详情页的"工作日期"要求项被抓成
// "工作日期:<值>" 标签；列表"发布时间"列空值时用它补位显示。
export function workPeriodOfTags(tags: readonly string[]): string | null {
  const prefix = '工作日期:';
  const found = tags.find((tag) => tag.startsWith(prefix));
  if (found === undefined) return null;
  const value = found.slice(prefix.length).trim();
  return value === '' ? null : value;
}
