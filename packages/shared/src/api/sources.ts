import { z } from 'zod';

import { SourceConfigSchema } from '../schemas/source-config';

// 07-api.md §3.2：来源管理 API。PATCH 只更新显式传入的字段（.strict() 拒绝未知键）。
export const PatchSourceRequestSchema = z
  .object({
    enabled: z.boolean().optional(),
    scheduleEnabled: z.boolean().optional(),
    config: SourceConfigSchema.optional(),
  })
  .strict();
export type PatchSourceRequest = z.infer<typeof PatchSourceRequestSchema>;

export const SourceCodeParamsSchema = z.object({ code: z.string().min(1) });
export type SourceCodeParams = z.infer<typeof SourceCodeParamsSchema>;
