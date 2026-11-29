import { z } from 'zod';

// 06-collector.md §5：来源配置。listUrls 为空时，启用来源或手动采集
// 返回 409 SOURCE_NOT_CONFIGURED。
export const SourceConfigSchema = z.object({
  listUrls: z.array(z.string().url()).max(10).default([]),
  maxItemsPerRun: z.number().int().min(1).max(100).default(20),
  maxPagesPerRun: z.number().int().min(1).max(100).default(30),
  minIntervalMs: z.number().int().min(3000).default(8000),
  scheduleCron: z.string().default('0 9,13,18 * * *'),
  // 设计扩展（T-17 验证结论）：猪八戒风控对 headless 指纹必拦，
  // 允许按来源配置有头采集；默认仍为无头。
  headedCollection: z.boolean().default(false),
});

export type SourceConfig = z.infer<typeof SourceConfigSchema>;
