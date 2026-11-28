// 06-collector.md §3：Adapter 标准化输出的商机。
// 字段对应 opportunities 表的可写字段，另加 externalId 与 sourceClosed。
// 03-domain.md §4 的预筛函数也以它为输入。
export interface NormalizedOpportunity {
  /** 来源内唯一 ID（从订单 URL 提取）；手动录入为 null */
  externalId: string | null;
  sourceUrl: string | null;
  title: string;
  /** 纯文本需求描述 */
  description: string;
  /** 详情页正文纯文本（≤ 50000 字） */
  detailText: string | null;
  /** Adapter 最近一次返回的结构化字段 */
  rawPayload?: unknown;
  budgetMinCents: number | null;
  budgetMaxCents: number | null;
  /** 预算原文，如"面议" */
  budgetText: string | null;
  durationDays: number | null;
  publishedAt: Date | null;
  deadlineAt: Date | null;
  tags: string[];
  /** 平台显示已结束、已关闭或已选标 */
  sourceClosed: boolean;
}

// 03-domain.md §4 / §3.3：预筛排除与跨来源重复的原因。
// 'duplicate' 不由 prefilter() 返回，在入库时标记。
export type PrefilterReason =
  | 'expired'
  | 'excluded_keyword'
  | 'budget_below_min'
  | 'source_closed'
  | 'duplicate';
