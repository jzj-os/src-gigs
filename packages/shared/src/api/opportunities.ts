import { z } from 'zod';

import { RecommendationSchema } from '../schemas/score';

// 07-api.md §3.1：商机 API 请求 schema，前后端共用。
// 时间一律 ISO 8601 UTC 字符串，金额字段以 Cents 结尾（整数，分）。

export const CategorySchema = z.enum(['development', 'automation', 'other', 'unknown']);
export type Category = z.infer<typeof CategorySchema>;

export const OpportunityStatusSchema = z.enum([
  'new',
  'following',
  'watching',
  'accepted',
  'rejected',
  'expired',
  'completed',
]);
export type OpportunityStatus = z.infer<typeof OpportunityStatusSchema>;

export const AnalysisStatusSchema = z.enum([
  'none',
  'queued',
  'running',
  'done',
  'failed',
  'needs_review',
  'skipped',
]);
export type AnalysisStatus = z.infer<typeof AnalysisStatusSchema>;

export const OpportunitySortSchema = z.enum(['priority', 'score', 'published', 'deadline']);
export type OpportunitySort = z.infer<typeof OpportunitySortSchema>;

// Fastify 的 querystring 解析把单个同名参数解析成字符串，重复参数解析成数组，
// 这里统一归一为数组
const arrayOf = <S extends z.ZodType>(schema: S) =>
  z.preprocess(
    (value) => (value === undefined || Array.isArray(value) ? value : [value]),
    z.array(schema).optional(),
  );

const boolParam = z.preprocess((value) => value === true || value === 'true', z.boolean());

export const ListOpportunitiesQuerySchema = z.object({
  q: z.string().min(1).optional(),
  source: arrayOf(z.string().min(1)),
  category: arrayOf(CategorySchema),
  status: z.preprocess(
    (value) => (value === undefined || Array.isArray(value) ? value : [value]),
    z.array(OpportunityStatusSchema).default(['new', 'following', 'watching']),
  ),
  analysisStatus: arrayOf(AnalysisStatusSchema),
  recommendation: arrayOf(RecommendationSchema),
  scoreMin: z.coerce.number().min(0).max(100).optional(),
  includeExcluded: boolParam.default(false),
  sort: OpportunitySortSchema.default('priority'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListOpportunitiesQuery = z.infer<typeof ListOpportunitiesQuerySchema>;

export const CreateOpportunityRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('url'), url: z.string().url() }),
  z.object({
    kind: z.literal('text'),
    text: z.string().min(10).max(20000),
    analyze: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('fields'),
    title: z.string().min(1).max(300),
    description: z.string().min(1),
    budgetMinCents: z.number().int().nonnegative().optional(),
    budgetMaxCents: z.number().int().nonnegative().optional(),
    durationDays: z.number().int().positive().optional(),
    deadlineAt: z.iso.datetime().optional(),
    tags: z.array(z.string().min(1)).optional(),
    // 仅允许 http(s)，防止 javascript: 等协议进入前端链接
    sourceUrl: z
      .string()
      .url()
      .refine((url) => /^https?:\/\//.test(url), '只允许 http(s) 链接')
      .optional(),
    analyze: z.boolean().optional(),
  }),
]);
export type CreateOpportunityRequest = z.infer<typeof CreateOpportunityRequestSchema>;

// PATCH /opportunities/:id：EditableFields（03-domain.md §8），deadlineAt 用 ISO 字符串传输
export const UpdateOpportunityRequestSchema = z
  .object({
    title: z.string().min(1).max(300).optional(),
    description: z.string().min(1).optional(),
    budgetMinCents: z.number().int().nonnegative().nullable().optional(),
    budgetMaxCents: z.number().int().nonnegative().nullable().optional(),
    durationDays: z.number().int().positive().nullable().optional(),
    deadlineAt: z.iso.datetime().nullable().optional(),
    tags: z.array(z.string().min(1)).optional(),
    category: CategorySchema.optional(),
  })
  .strict();
export type UpdateOpportunityRequest = z.infer<typeof UpdateOpportunityRequestSchema>;

export const AnalyzeRequestSchema = z.object({
  forceCategory: z.enum(['development', 'automation']).optional(),
});
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

export const ChangeStatusRequestSchema = z.object({
  to: OpportunityStatusSchema,
  reason: z.string().min(1).optional(),
  notes: z.string().optional(),
});
export type ChangeStatusRequest = z.infer<typeof ChangeStatusRequestSchema>;

export const DeliveryStatusSchema = z.enum(['in_progress', 'delivered', 'cancelled']);
export type DeliveryStatus = z.infer<typeof DeliveryStatusSchema>;

export const UpsertExecutionRequestSchema = z
  .object({
    contractCents: z.number().int().nonnegative().nullable().optional(),
    platformFeeCents: z.number().int().nonnegative().optional(),
    toolCostCents: z.number().int().nonnegative().optional(),
    otherCostCents: z.number().int().nonnegative().optional(),
    actualHours: z.number().positive().nullable().optional(),
    deliveryStatus: DeliveryStatusSchema.optional(),
    reviewNotes: z.string().nullable().optional(),
  })
  .strict();
export type UpsertExecutionRequest = z.infer<typeof UpsertExecutionRequestSchema>;

// 来源漏斗统计（用户需求 2026-12-03）：原始抓到/保留/淘汰
export const FunnelStatsQuerySchema = z.object({
  source: z.string().min(1).optional(),
});
export const OpportunityFunnelStatsSchema = z.object({
  total: z.number().int().nonnegative(),
  kept: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
});
export type OpportunityFunnelStats = z.infer<typeof OpportunityFunnelStatsSchema>;
