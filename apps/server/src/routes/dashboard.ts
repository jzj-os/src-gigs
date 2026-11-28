import type { FastifyInstance } from 'fastify';

import {
  getDashboardCounts,
  getDashboardAlerts,
  getDashboardSources,
  listOpportunities,
  readSettings,
  type AppConfig,
  type DomainCtx,
} from '@os/core';
import { apiSuccess } from '@os/shared';

import { API_PREFIX } from '../session';

// 07-api.md §3.3：GET /dashboard（counts、alerts、sources、top）。
export function registerDashboardRoutes(
  app: FastifyInstance,
  ctx: DomainCtx,
  config: AppConfig,
): void {
  app.get(`${API_PREFIX}/dashboard`, async () => {
    const { preference } = await readSettings(ctx.db);
    const [countsResult, alerts, sources] = await Promise.all([
      getDashboardCounts(ctx.db, {
        now: new Date(),
        qualifiedThreshold: preference.qualifiedThreshold,
        llmBudgetUsd: config.llm.dailyBudgetUsd,
      }),
      getDashboardAlerts(ctx.db, { now: new Date() }),
      getDashboardSources(ctx.db),
    ]);
    const { items } = await listOpportunities(ctx.db, {
      status: ['new', 'following', 'watching'],
      includeExcluded: false,
      sort: 'priority',
      page: 1,
      pageSize: 5,
    });
    return apiSuccess({
      counts: countsResult.counts,
      alerts: {
        workerDown: alerts.workerDown,
        llmBudgetExceeded:
          countsResult.llmCostTodayUsd >= countsResult.llmBudgetUsd,
        pausedSources: alerts.pausedSources,
        webhookNotConfigured: config.webhook.url === null,
      },
      llmCostTodayUsd: countsResult.llmCostTodayUsd,
      llmBudgetUsd: countsResult.llmBudgetUsd,
      sources: [...sources],
      top: items,
    });
  });
}
