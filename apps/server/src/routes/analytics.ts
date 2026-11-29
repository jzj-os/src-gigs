import type { FastifyInstance } from 'fastify';

import { getAnalytics, type DomainCtx } from '@os/core';
import { AnalyticsQuerySchema, apiSuccess } from '@os/shared';

import { API_PREFIX } from '../session';

// 07-api.md §3.3：GET /analytics —— 04-scoring.md §8 的收益统计指标（P1）。
// 时间范围以商机 createdAt 过滤（设计未覆盖，采用最简单的口径）。
export function registerAnalyticsRoutes(app: FastifyInstance, ctx: DomainCtx): void {
  app.get(
    `${API_PREFIX}/analytics`,
    { schema: { querystring: AnalyticsQuerySchema } },
    async (req) => {
      const query = AnalyticsQuerySchema.parse(req.query);
      const result = await getAnalytics(ctx.db, {
        now: new Date(),
        timeRangeDays: query.timeRange,
      });
      return apiSuccess(result);
    },
  );
}
