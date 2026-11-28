import type { FastifyInstance } from 'fastify';

import { getDashboardCounts, readSettings, type AppConfig, type DomainCtx } from '@os/core';
import { apiSuccess } from '@os/shared';

import { API_PREFIX } from '../session';

// 07-api.md §3.3：GET /dashboard。T-09 只做 counts 与 LLM 花费，
// alerts/sources/top 留 T-15，先返回空/默认值。
export function registerDashboardRoutes(
  app: FastifyInstance,
  ctx: DomainCtx,
  config: AppConfig,
): void {
  app.get(`${API_PREFIX}/dashboard`, async () => {
    const { preference } = await readSettings(ctx.db);
    const result = await getDashboardCounts(ctx.db, {
      now: new Date(),
      qualifiedThreshold: preference.qualifiedThreshold,
      llmBudgetUsd: config.llm.dailyBudgetUsd,
    });
    return apiSuccess({
      counts: result.counts,
      alerts: {
        // TODO(T-15)：workerDown、pausedSources、webhookNotConfigured 由 dashboard 聚合补齐
        workerDown: false,
        llmBudgetExceeded: result.llmCostTodayUsd >= result.llmBudgetUsd,
        pausedSources: [],
        webhookNotConfigured: config.webhook.url === null,
      },
      llmCostTodayUsd: result.llmCostTodayUsd,
      llmBudgetUsd: result.llmBudgetUsd,
      sources: [],
      top: [],
    });
  });
}
