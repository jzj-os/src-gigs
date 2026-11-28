import { z } from 'zod';

// 07-api.md §3.5：集成接口（OpenClaw）。

export const INTEGRATION_MAX_LIMIT = 50;

export const IntegrationTopQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(INTEGRATION_MAX_LIMIT).default(5),
});
export type IntegrationTopQuery = z.infer<typeof IntegrationTopQuerySchema>;

// 集成接口不能设为 accepted（接单必须由用户在 Web 上确认，PRD 4.7）
export const INTEGRATION_ALLOWED_STATUSES = ['following', 'watching', 'rejected'] as const;

export const IntegrationChangeStatusRequestSchema = z.object({
  to: z.enum(INTEGRATION_ALLOWED_STATUSES),
  reason: z.string().min(1).optional(),
  notes: z.string().optional(),
});
export type IntegrationChangeStatusRequest = z.infer<typeof IntegrationChangeStatusRequestSchema>;
