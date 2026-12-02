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

// AI 参与模式（用户需求 2026-12-02，修订：去掉"我+AI"）：仅保留
// 自动化兼职 = "我建 AI"——搭一个 AI 系统替我做；其余分类无模式。
export type AiMode = '我建AI';

export function aiModeOf(category: string): AiMode | null {
  if (category === 'automation') return '我建AI';
  return null;
}
