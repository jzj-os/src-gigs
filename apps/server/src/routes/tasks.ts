import type { FastifyInstance } from 'fastify';

import {
  listAnalyses,
  listCollectionTasks,
  listOutboxEvents,
  retryOutboxEvent,
  TASK_LIST_PAGE_SIZE,
  type DomainCtx,
} from '@os/core';
import {
  apiSuccess,
  ListAnalysesQuerySchema,
  ListCollectionTasksQuerySchema,
  ListOutboxEventsQuerySchema,
  OutboxEventIdParamsSchema,
} from '@os/shared';

import { API_PREFIX } from '../session';

// 07-api.md §3.3：任务中心接口（采集 / 分析 / 通知）
export function registerTaskRoutes(app: FastifyInstance, ctx: DomainCtx): void {
  app.get(
    `${API_PREFIX}/collection-tasks`,
    { schema: { querystring: ListCollectionTasksQuerySchema } },
    async (req) => {
      const query = ListCollectionTasksQuerySchema.parse(req.query);
      const { items, total } = await listCollectionTasks(ctx.db, query);
      return apiSuccess(items, { total, page: query.page, pageSize: TASK_LIST_PAGE_SIZE });
    },
  );

  app.get(
    `${API_PREFIX}/analyses`,
    { schema: { querystring: ListAnalysesQuerySchema } },
    async (req) => {
      const query = ListAnalysesQuerySchema.parse(req.query);
      const { items, total } = await listAnalyses(ctx.db, query);
      return apiSuccess(items, { total, page: query.page, pageSize: TASK_LIST_PAGE_SIZE });
    },
  );

  app.get(
    `${API_PREFIX}/outbox-events`,
    { schema: { querystring: ListOutboxEventsQuerySchema } },
    async (req) => {
      const query = ListOutboxEventsQuerySchema.parse(req.query);
      const { items, total } = await listOutboxEvents(ctx.db, query);
      return apiSuccess(items, { total, page: query.page, pageSize: TASK_LIST_PAGE_SIZE });
    },
  );

  app.post(
    `${API_PREFIX}/outbox-events/:id/retry`,
    { schema: { params: OutboxEventIdParamsSchema } },
    async (req) => {
      const { id } = OutboxEventIdParamsSchema.parse(req.params);
      await retryOutboxEvent(ctx.db, id);
      return apiSuccess({ retried: true });
    },
  );
}
