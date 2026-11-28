import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import {
  AppError,
  changeStatus,
  getOpportunityStatus,
  requestAnalysis,
  upsertExecution,
  type DomainCtx,
} from '@os/core';
import {
  AnalyzeRequestSchema,
  apiSuccess,
  ChangeStatusRequestSchema,
  DECISION_REASONS,
  UpsertExecutionRequestSchema,
} from '@os/shared';

import { API_PREFIX } from '../session';

const IdParamsSchema = z.object({ id: z.string().uuid() });

// PUT /:id/execution 仅 status IN (accepted, completed) 允许（07 §3.1）
const EXECUTION_ALLOWED_STATUSES = ['accepted', 'completed'] as const;

// 07 §3.1：analyze → 202；status → 校验 reason；execution → 409 守卫
export function registerOpportunityActionRoutes(app: FastifyInstance, ctx: DomainCtx): void {
  app.post(
    `${API_PREFIX}/opportunities/:id/analyze`,
    { schema: { params: IdParamsSchema, body: AnalyzeRequestSchema } },
    async (req, reply) => {
      const { id } = IdParamsSchema.parse(req.params);
      const { forceCategory } = AnalyzeRequestSchema.parse(req.body);
      await requestAnalysis(ctx, id, forceCategory);
      return reply.status(202).send(apiSuccess({ queued: true }));
    },
  );

  app.post(
    `${API_PREFIX}/opportunities/:id/status`,
    { schema: { params: IdParamsSchema, body: ChangeStatusRequestSchema } },
    async (req) => {
      const { id } = IdParamsSchema.parse(req.params);
      const { to, reason, notes } = ChangeStatusRequestSchema.parse(req.body);
      assertReasonValid(to, reason);
      const opportunity = await changeStatus(ctx, id, to, reason, notes);
      return apiSuccess(opportunity);
    },
  );

  app.put(
    `${API_PREFIX}/opportunities/:id/execution`,
    { schema: { params: IdParamsSchema, body: UpsertExecutionRequestSchema } },
    async (req) => {
      const { id } = IdParamsSchema.parse(req.params);
      const input = UpsertExecutionRequestSchema.parse(req.body);
      await assertExecutionAllowed(ctx, id);
      const execution = await upsertExecution(ctx, id, input);
      return apiSuccess(execution);
    },
  );
}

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

async function assertExecutionAllowed(ctx: DomainCtx, id: string): Promise<void> {
  const status = await getOpportunityStatus(ctx.db, id);
  if (status === null) {
    throw new AppError('OPPORTUNITY_NOT_FOUND', `商机不存在：${id}`, { httpStatus: 404 });
  }
  if (!(EXECUTION_ALLOWED_STATUSES as readonly string[]).includes(status)) {
    throw new AppError(
      'INVALID_TRANSITION',
      `状态为 ${status} 时不能修改执行记录，仅 accepted、completed 允许`,
      { httpStatus: 409, details: { status } },
    );
  }
}
