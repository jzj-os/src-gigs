import { RlAccountSchema, RlSiteSchema } from '@os/shared';
import { z } from 'zod';

// 03-domain.md §7：队列名、payload schema、单例键。
// singletonSeconds 用于"同键未完成的任务只保留一个"，取值对齐各队列的超时时间。
export const COLLECTION_QUEUE = 'collection';
export const ANALYSIS_QUEUE = 'analysis';
export const MAINTENANCE_QUEUE = 'maintenance';
export const RL_MONITOR_QUEUE = 'rl-monitor';

export const CollectionTriggerSchema = z.enum(['manual', 'schedule', 'cli', 'url']);
export type CollectionTrigger = z.infer<typeof CollectionTriggerSchema>;

export const CollectionPayloadSchema = z.object({
  sourceCode: z.string().min(1),
  trigger: CollectionTriggerSchema,
  url: z.string().url().optional(),
});
export type CollectionPayload = z.infer<typeof CollectionPayloadSchema>;

export const ForceCategorySchema = z.enum(['development', 'automation']);
export type ForceCategory = z.infer<typeof ForceCategorySchema>;

export const AnalysisPayloadSchema = z.object({
  opportunityId: z.string().uuid(),
  forceCategory: ForceCategorySchema.optional(),
});
export type AnalysisPayload = z.infer<typeof AnalysisPayloadSchema>;

export const MaintenanceTaskSchema = z.enum(['hourly', 'daily', 'rescore_all']);
export type MaintenanceTask = z.infer<typeof MaintenanceTaskSchema>;

export const MaintenancePayloadSchema = z.object({ task: MaintenanceTaskSchema });
export type MaintenancePayload = z.infer<typeof MaintenancePayloadSchema>;

// 10-rl-monitor.md：RL 监测一轮检查。site / account 可选，省略即检查全部启用的账号。
export const RlMonitorTriggerSchema = z.enum(['manual', 'schedule', 'cli']);
export type RlMonitorTrigger = z.infer<typeof RlMonitorTriggerSchema>;
// strict：站点与账号写错（或拼错参数名）时直接拒绝，而不是悄悄检查全部账号
export const RlMonitorPayloadSchema = z.strictObject({
  trigger: RlMonitorTriggerSchema,
  site: RlSiteSchema.optional(),
  account: RlAccountSchema.optional(),
});
export type RlMonitorPayload = z.infer<typeof RlMonitorPayloadSchema>;

// pg-boss 12：重试与超时是队列属性（createQueue），并发是 worker 属性（localConcurrency）
export interface QueueRetryOptions {
  readonly expireInSeconds: number;
  readonly retryLimit: number;
  readonly retryDelay: number;
  readonly retryBackoff: boolean;
}

export interface QueueDefinition<T> {
  readonly name: string;
  readonly schema: z.ZodType<T>;
  readonly singletonKey: (payload: T) => string;
  readonly singletonSeconds: number;
  readonly localConcurrency: number;
  readonly queueOptions: QueueRetryOptions;
}

// 单例窗口取自 03 §7 的超时列：collection 15 分钟、analysis 5 分钟、maintenance 30 分钟
export const QUEUE_DEFINITIONS = {
  collection: {
    name: COLLECTION_QUEUE,
    schema: CollectionPayloadSchema,
    singletonKey: (p: CollectionPayload) => `collection:${p.sourceCode}`,
    singletonSeconds: 15 * 60,
    localConcurrency: 1,
    queueOptions: {
      // boss_zhipin 全量模式：8 入口 × 5 页 ≈ 600 条详情点击，受 5s 限速
      // 首轮约 1-1.5 小时；过期会触发重试与 SOURCE_IN_USE 竞态，放宽到 3 小时
      expireInSeconds: 3 * 60 * 60,
      retryLimit: 1,
      retryDelay: 5 * 60,
      retryBackoff: false,
    },
  },
  analysis: {
    name: ANALYSIS_QUEUE,
    schema: AnalysisPayloadSchema,
    singletonKey: (p: AnalysisPayload) => `analysis:${p.opportunityId}`,
    singletonSeconds: 5 * 60,
    localConcurrency: 2,
    queueOptions: { expireInSeconds: 5 * 60, retryLimit: 3, retryDelay: 30, retryBackoff: true },
  },
  maintenance: {
    name: MAINTENANCE_QUEUE,
    schema: MaintenancePayloadSchema,
    singletonKey: (p: MaintenancePayload) => `maintenance:${p.task}`,
    singletonSeconds: 30 * 60,
    localConcurrency: 1,
    queueOptions: { expireInSeconds: 30 * 60, retryLimit: 0, retryDelay: 0, retryBackoff: false },
  },
  rlMonitor: {
    // 每个浏览器串行检查：整轮全局单例，不重试（下一轮调度会再来）
    name: RL_MONITOR_QUEUE,
    schema: RlMonitorPayloadSchema,
    singletonKey: () => 'rl-monitor',
    singletonSeconds: 15 * 60,
    localConcurrency: 1,
    queueOptions: { expireInSeconds: 15 * 60, retryLimit: 0, retryDelay: 0, retryBackoff: false },
  },
} as const;

export type QueueName = keyof typeof QUEUE_DEFINITIONS;

export function parsePayload<T extends QueueName>(
  queue: T,
  payload: unknown,
): z.infer<(typeof QUEUE_DEFINITIONS)[T]['schema']> {
  const def = QUEUE_DEFINITIONS[queue];
  return def.schema.parse(payload) as z.infer<(typeof QUEUE_DEFINITIONS)[T]['schema']>;
}
