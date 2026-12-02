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
  score: 'AI 机会分',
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

export const TASK_STATUS_LABELS: Record<string, string> = {
  running: '运行中',
  succeeded: '成功',
  partial: '部分成功',
  failed: '失败',
};

export const TRIGGER_LABELS: Record<string, string> = {
  manual: '手动',
  schedule: '定时',
  cli: 'CLI',
  url: '链接录入',
};

export const ANALYSIS_RUN_STATUS_LABELS: Record<string, string> = {
  running: '运行中',
  succeeded: '成功',
  failed: '失败',
};

export const OUTBOX_STATUS_LABELS: Record<string, string> = {
  pending: '待发送',
  sent: '已发送',
  failed: '等待重试',
  dead: '已死信',
  skipped: '已跳过',
};

export const SESSION_STATUS_LABELS: Record<string, string> = {
  unknown: '未知',
  logged_in: '已登录',
  logged_out: '未登录',
  challenge: '出现验证页',
};

// 事件类型以 03-domain.md §6 与现有实现为准（opportunity.qualified 目前
// 只出现在 DEFAULT_WEBHOOK_EVENTS 与 dispatcher 订阅里，一并给出标签）
export const OUTBOX_EVENT_LABELS: Record<string, string> = {
  'opportunity.created': '新商机',
  'opportunity.qualified': '商机达标',
  'opportunity.expiring': '商机将过期',
  'collector.failed': '采集失败',
  'system.test': '系统测试',
};

export function taskStatusLabel(status: string): string {
  return TASK_STATUS_LABELS[status] ?? status;
}

export function triggerLabel(trigger: string): string {
  return TRIGGER_LABELS[trigger] ?? trigger;
}

export function analysisRunStatusLabel(status: string): string {
  return ANALYSIS_RUN_STATUS_LABELS[status] ?? status;
}

export function outboxStatusLabel(status: string): string {
  return OUTBOX_STATUS_LABELS[status] ?? status;
}

export function outboxEventLabel(eventType: string): string {
  return OUTBOX_EVENT_LABELS[eventType] ?? eventType;
}

export function sessionStatusLabel(status: string): string {
  return SESSION_STATUS_LABELS[status] ?? status;
}
