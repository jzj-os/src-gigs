import { z } from 'zod';

import { CategorySchema } from './opportunities';

// 07-api.md §3.3：GET /analytics（04-scoring.md §8 的收益统计指标，P1）。
// 设计未覆盖：可选的时间范围值，采用 30 / 90 / 365 天，默认 90。
export const TIME_RANGE_OPTIONS = [30, 90, 365] as const;

export const AnalyticsQuerySchema = z.object({
  timeRange: z.coerce
    .number()
    .int()
    .pipe(z.union([z.literal(30), z.literal(90), z.literal(365)]))
    .default(90),
});
export type AnalyticsQuery = z.infer<typeof AnalyticsQuerySchema>;

export const AnalyticsMetricsSchema = z.object({
  analyzedCount: z.number().int().nonnegative(),
  acceptedCount: z.number().int().nonnegative(),
  conversionRate: z.number().nullable(),
  totalContractCents: z.number().int().nonnegative(),
  totalActualHours: z.number().nullable(),
  avgActualHourlyCents: z.number().nullable(),
  avgHoursDeviation: z.number().nullable(),
});
export type AnalyticsMetrics = z.infer<typeof AnalyticsMetricsSchema>;

export const AnalyticsResponseSchema = z.object({
  totals: AnalyticsMetricsSchema,
  byCategory: z.array(AnalyticsMetricsSchema.extend({ category: CategorySchema })),
});
export type AnalyticsResponse = z.infer<typeof AnalyticsResponseSchema>;
