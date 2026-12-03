import { z } from 'zod';

// 06-collector.md §5：来源配置。listUrls 为空时，启用来源或手动采集
// 返回 409 SOURCE_NOT_CONFIGURED。
export const SourceConfigSchema = z.object({
  listUrls: z.array(z.string().url()).max(10).default([]),
  // 增量采集（2026-11-30）：上限放宽到 1000/200——"全部抓"需要覆盖大类目
  // （八戒兼职"配音"搜索约 660 岗），已知条目每轮只更新 lastSeen，不重复抓详情
  maxItemsPerRun: z.number().int().min(1).max(1000).default(20),
  maxPagesPerRun: z.number().int().min(1).max(200).default(30),
  minIntervalMs: z.number().int().min(3000).default(8000),
  scheduleCron: z.string().default('0 9,13,18 * * *'),
  // 设计扩展（T-17 验证结论）：猪八戒风控对 headless 指纹必拦，
  // 允许按来源配置有头采集；默认仍为无头。
  headedCollection: z.boolean().default(false),
  // 设计扩展（boss_zhipin，2026-12-03）：风控要求用户手动启动的真实 Chrome
  // （--remote-debugging-port），采集器通过 CDP 搭车；有值 = CDP 模式。
  cdpEndpoint: z.string().url().optional(),
});

export type SourceConfig = z.infer<typeof SourceConfigSchema>;
