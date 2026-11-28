import type { FastifyInstance } from 'fastify';

import {
  AppError,
  listSourcesWithTasks,
  requestSourceCollect,
  resumeSource,
  updateSourceFields,
  type DomainCtx,
} from '@os/core';
import { apiSuccess, PatchSourceRequestSchema, SourceCodeParamsSchema } from '@os/shared';

import { API_PREFIX } from '../session';

// 07-api.md §3.2：来源管理接口。
// 设计未覆盖（提交说明）：PATCH 只更新显式传入的字段，不改动未提及字段；
// manual 来源不可采集（无 adapter），collect 返回 409 SOURCE_DISABLED。
export function registerSourceRoutes(app: FastifyInstance, ctx: DomainCtx): void {
  app.get(`${API_PREFIX}/sources`, async () => {
    const sources = await listSourcesWithTasks(ctx.db);
    return apiSuccess(sources);
  });

  app.patch(
    `${API_PREFIX}/sources/:code`,
    { schema: { params: SourceCodeParamsSchema, body: PatchSourceRequestSchema } },
    async (req) => {
      const { code } = SourceCodeParamsSchema.parse(req.params);
      const patch = PatchSourceRequestSchema.parse(req.body);
      const updated = await updateSourceFields(ctx.db, code, patch).catch(() => {
        throw new AppError('SOURCE_NOT_FOUND', `来源不存在：${code}`, { httpStatus: 404 });
      });
      return apiSuccess(updated);
    },
  );

  app.post(
    `${API_PREFIX}/sources/:code/collect`,
    { schema: { params: SourceCodeParamsSchema } },
    async (req, reply) => {
      const { code } = SourceCodeParamsSchema.parse(req.params);
      await requestSourceCollect(ctx, code);
      return reply.status(202).send(apiSuccess({ queued: true }));
    },
  );

  app.post(
    `${API_PREFIX}/sources/:code/resume`,
    { schema: { params: SourceCodeParamsSchema } },
    async (req) => {
      const { code } = SourceCodeParamsSchema.parse(req.params);
      await resumeSource(ctx, code);
      const updated = await updateSourceFields(ctx.db, code, {});
      return apiSuccess(updated);
    },
  );
}
