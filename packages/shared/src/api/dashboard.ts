import { z } from 'zod';

// 07-api.md §3.3：Dashboard（T-09 只做 counts 与 LLM 花费；alerts/sources/top 由 T-15 补齐）
export const DashboardCountsSchema = z.object({
  todayNew: z.number().int().nonnegative(),
  pendingAnalysis: z.number().int().nonnegative(),
  needsReview: z.number().int().nonnegative(),
  qualified: z.number().int().nonnegative(),
  following: z.number().int().nonnegative(),
  expiringSoon: z.number().int().nonnegative(),
});
export type DashboardCounts = z.infer<typeof DashboardCountsSchema>;
