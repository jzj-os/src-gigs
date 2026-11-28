import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import {
  AppError,
  changeStatus,
  getOpportunitySummary,
  listOpportunities,
  type DomainCtx,
} from '@os/core';
import {
  apiSuccess,
  DECISION_REASONS,
  IntegrationChangeStatusRequestSchema,
  IntegrationTopQuerySchema,
} from '@os/shared';

import { API_PREFIX } from '../session';

const IdParamsSchema = z.object({ id: z.string().uuid() });

// 07-api.md §3.5：集成接口（OpenClaw）。
// 认证由 auth-hook 处理（Bearer INTEGRATION_TOKEN）；状态变更 actor='integration'。
export function registerIntegrationRoutes(app: FastifyInstance, ctx: DomainCtx): void {
  const integrationCtx: DomainCtx = { ...ctx, actor: 'integration' };

  app.get(
    `${API_PREFIX}/integrations/opportunities/top`,
    { schema: { querystring: IntegrationTopQuerySchema } },
    async (req) => {
      const { limit } = IntegrationTopQuerySchema.parse(req.query);
      const { items, total } = await listOpportunities(ctx.db, {
        status: ['new', 'following', 'watching'],
        includeExcluded: false,
        sort: 'priority',
        page: 1,
        pageSize: limit,
      });
      return apiSuccess(items, { total, page: 1, pageSize: limit });
    },
  );

  app.get(
    `${API_PREFIX}/integrations/opportunities/:id`,
    { schema: { params: IdParamsSchema } },
    async (req) => {
      const { id } = IdParamsSchema.parse(req.params);
      const summary = await getOpportunitySummary(ctx.db, id);
      if (summary === null) {
        // 07 §5：通用 NOT_FOUND（changeStatus 的 404 沿用既有 OPPORTUNITY_NOT_FOUND）
        throw new AppError('NOT_FOUND', 'Not found', { httpStatus: 404 });
      }
      return apiSuccess(summary);
    },
  );

  app.post(
    `${API_PREFIX}/integrations/opportunities/:id/status`,
    {
      schema: { params: IdParamsSchema, body: IntegrationChangeStatusRequestSchema },
    },
    async (req) => {
      const { id } = IdParamsSchema.parse(req.params);
      const { to, reason, notes } = IntegrationChangeStatusRequestSchema.parse(req.body);
      assertReasonValid(to, reason);
      const opportunity = await changeStatus(integrationCtx, id, to, reason, notes);
      return apiSuccess(opportunity);
    },
  );
}

// 07 §3.1：reason 必须属于 DECISION_REASONS[to]（与 Web 端 status 接口一致）
function assertReasonValid(to: string, reason: string | undefined): void {
  if (reason === undefined) return;
  const allowed = DECISION_REASONS[to as keyof typeof DECISION_REASONS];
  if (allowed === undefined || !allowed.includes(reason as never)) {
    throw new AppError('VALIDATION_ERROR', `reason 必须属于 ${to} 的可选原因`, {
      httpStatus: 400,
      details: { to, reason, allowed },
    });
  }
}
