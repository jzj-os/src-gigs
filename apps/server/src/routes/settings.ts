import type { FastifyInstance } from 'fastify';

import {
  AppError,
  enqueue,
  readSettings,
  saveSettings,
  type AppConfig,
  type DomainCtx,
} from '@os/core';
import { apiSuccess, SettingsPayloadSchema } from '@os/shared';

import { API_PREFIX } from '../session';

// 07-api.md §3.4：GET/PUT /settings、POST /settings/rescore
export function registerSettingsRoutes(
  app: FastifyInstance,
  ctx: DomainCtx,
  config: AppConfig,
): void {
  app.get(`${API_PREFIX}/settings`, async () => {
    const settings = await readSettings(ctx.db);
    return apiSuccess({ preference: settings.preference, policy: settings.policy });
  });

  app.put(`${API_PREFIX}/settings`, { schema: { body: SettingsPayloadSchema } }, async (req) => {
    const body = SettingsPayloadSchema.parse(req.body);
    const saved = await saveSettings(ctx.db, body);
    return apiSuccess({ preference: saved.preference, policy: saved.policy });
  });

  // boss 由 buildApp deps 注入：server 进程只做 send，不做 job 处理；
  // 未注入（null）时返回 503（设计未覆盖，见提交说明）
  app.post(`${API_PREFIX}/settings/rescore`, async (_req, reply) => {
    if (ctx.boss === null) {
      throw new AppError('SERVICE_UNAVAILABLE', '任务队列不可用', { httpStatus: 503 });
    }
    await enqueue(ctx.boss, 'maintenance', { task: 'rescore_all' });
    return reply.status(202).send(apiSuccess({ queued: true }));
  });

  // TODO(T-15)：POST /settings/webhook-test（07 §3.4）
  void config;
}
