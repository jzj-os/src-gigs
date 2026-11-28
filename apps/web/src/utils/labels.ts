import type { AnalysisStatus, Category, OpportunityStatus, Recommendation } from '@os/shared';

// 08-web.md §3：枚举值的中文显示
export const CATEGORY_LABELS: Record<Category, string> = {
  development: '开发项目',
  automation: '自动化兼职',
  other: '其他',
  unknown: '未知',
};

export const STATUS_LABELS: Record<OpportunityStatus, string> = {
  new: '新商机',
  following: '重点跟进',
  watching: '观察中',
  accepted: '已接单',
  rejected: '已拒绝',
  expired: '已过期',
  completed: '已完成',
};

export const ANALYSIS_STATUS_LABELS: Record<AnalysisStatus, string> = {
  none: '未分析',
  queued: '排队中',
  running: '分析中',
  done: '已分析',
  failed: '分析失败',
  needs_review: '待人工复核',
  skipped: '已跳过',
};

export const RECOMMENDATION_LABELS: Record<Recommendation, string> = {
  strong_yes: '强烈推荐',
  yes: '推荐',
  maybe: '一般',
  no: '不推荐',
};

export const SORT_LABELS: Record<string, string> = {
  priority: '优先级',
  score: '分数',
  published: '发布时间',
  deadline: '截止时间',
};

export const SOURCE_LABELS: Record<string, string> = {
  manual: '手动录入',
  programmer_inn: '程序员客栈',
  zbj: '猪八戒网',
};

export function analysisStatusLabel(status: string): string {
  return ANALYSIS_STATUS_LABELS[status as AnalysisStatus] ?? status;
}

export function recommendationLabel(recommendation: string | null): string {
  if (recommendation === null) return '';
  return RECOMMENDATION_LABELS[recommendation as Recommendation] ?? recommendation;
}

export function sourceLabel(code: string): string {
  return SOURCE_LABELS[code] ?? code;
}
