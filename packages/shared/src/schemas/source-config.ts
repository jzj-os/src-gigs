import { z } from 'zod';

// 06-collector.md §5：来源配置。listUrls 为空时，启用来源或手动采集
// 返回 409 SOURCE_NOT_CONFIGURED。
export const SourceConfigSchema = z.object({
  listUrls: z.array(z.string().url()).max(10).default([]),
  maxItemsPerRun: z.number().int().min(1).max(100).default(20),
  maxPagesPerRun: z.number().int().min(1).max(100).default(30),
  minIntervalMs: z.number().int().min(3000).default(8000),
  scheduleCron: z.string().default('0 9,13,18 * * *'),
});

export type SourceConfig = z.infer<typeof SourceConfigSchema>;
