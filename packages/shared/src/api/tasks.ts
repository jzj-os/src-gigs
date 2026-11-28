import { z } from 'zod';

// 07-api.md §3.3：任务中心接口的查询 schema。
// 设计未覆盖：分页大小不作为查询参数，固定为 TASK_LIST_PAGE_SIZE（见 core db 层）。

export const TaskStatusSchema = z.enum(['running', 'succeeded', 'partial', 'failed']);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const AnalysisRunStatusSchema = z.enum(['running', 'succeeded', 'failed']);
export type AnalysisRunStatus = z.infer<typeof AnalysisRunStatusSchema>;

export const OutboxStatusSchema = z.enum(['pending', 'sent', 'failed', 'dead', 'skipped']);
export type OutboxStatus = z.infer<typeof OutboxStatusSchema>;

export const ListCollectionTasksQuerySchema = z.object({
  sourceCode: z.string().min(1).optional(),
  status: TaskStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type ListCollectionTasksQuery = z.infer<typeof ListCollectionTasksQuerySchema>;

export const ListAnalysesQuerySchema = z.object({
  status: AnalysisRunStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type ListAnalysesQuery = z.infer<typeof ListAnalysesQuerySchema>;

export const ListOutboxEventsQuerySchema = z.object({
  status: OutboxStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type ListOutboxEventsQuery = z.infer<typeof ListOutboxEventsQuerySchema>;

export const OutboxEventIdParamsSchema = z.object({ id: z.string().uuid() });
export type OutboxEventIdParams = z.infer<typeof OutboxEventIdParamsSchema>;
