import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import {
  AppError,
  computeActual,
  enqueue,
  createManualOpportunity,
  getOpportunityDetail,
  listOpportunities,
  opportunityFunnelStats,
  updateOpportunityFields,
  type ActualResult,
  type DomainCtx,
  type OpportunityExecution,
} from '@os/core';
import {
  apiSuccess,
  CreateOpportunityRequestSchema,
  FunnelStatsQuerySchema,
  ListOpportunitiesQuerySchema,
  matchSourceUrl,
  type NormalizedOpportunity,
  type UpdateOpportunityRequest,
  UpdateOpportunityRequestSchema,
} from '@os/shared';

import { API_PREFIX } from '../session';

const MAX_TITLE_FROM_TEXT = 60;

const IdParamsSchema = z.object({ id: z.string().uuid() });

// 07-api.md §1：路由处理函数只做解析入参、调用领域服务/查询函数、返回结果
export function registerOpportunityRoutes(app: FastifyInstance, ctx: DomainCtx): void {
  app.get(
    `${API_PREFIX}/opportunities`,
    { schema: { querystring: ListOpportunitiesQuerySchema } },
    async (req) => {
      const query = ListOpportunitiesQuerySchema.parse(req.query);
      const { items, total } = await listOpportunities(ctx.db, query);
      return apiSuccess(items, { total, page: query.page, pageSize: query.pageSize });
    },
  );

  // 来源漏斗统计（用户需求 2026-12-03）：原始抓到/保留/淘汰
  app.get(
    `${API_PREFIX}/opportunities/funnel-stats`,
    { schema: { querystring: FunnelStatsQuerySchema } },
    async (req) => {
      const { source } = FunnelStatsQuerySchema.parse(req.query);
      const stats = await opportunityFunnelStats(ctx.db, source ?? null);
      return apiSuccess(stats);
    },
  );

  app.post(
    `${API_PREFIX}/opportunities`,
    { schema: { body: CreateOpportunityRequestSchema } },
    async (req, reply) => {
      const body = CreateOpportunityRequestSchema.parse(req.body);
      if (body.kind === 'url') {
        // 06 §8：用 shared 的 URL 规则匹配来源（server 不 import collectors）
        const match = matchSourceUrl(body.url);
        if (match === null) {
          throw new AppError('URL_NOT_COLLECTABLE', '无法识别的链接，请改用粘贴文本录入', {
            httpStatus: 422,
          });
        }
        const source = await ctx.db.source.findUnique({ where: { code: match.sourceCode } });
        if (source === null || !source.enabled) {
          throw new AppError(
            'URL_NOT_COLLECTABLE',
            `来源未启用：${match.sourceCode}，请先在来源管理页启用`,
            {
              httpStatus: 422,
            },
          );
        }
        if (source.sessionStatus !== 'logged_in') {
          throw new AppError(
            'URL_NOT_COLLECTABLE',
            `来源未登录或会话失效：${source.name}，请在运行 worker 的电脑上执行 pnpm cli source:login ${source.code}`,
            { httpStatus: 422 },
          );
        }
        if (ctx.boss === null) {
          throw new AppError('INTERNAL_ERROR', '任务队列不可用', { httpStatus: 500 });
        }
        await enqueue(ctx.boss, 'collection', {
          sourceCode: match.sourceCode,
          trigger: 'url',
          url: body.url,
        });
        return reply.status(202).send(apiSuccess({ queued: true }));
      }
      const input = body.kind === 'text' ? fromText(body.text) : fromFields(body);
      // 07 §3.1：analyze 默认 true
      const opportunity = await createManualOpportunity(ctx, input, {
        analyze: body.analyze ?? true,
      });
      return reply.status(201).send(apiSuccess(opportunity));
    },
  );

  app.get(
    `${API_PREFIX}/opportunities/:id`,
    { schema: { params: IdParamsSchema } },
    async (req) => {
      const { id } = IdParamsSchema.parse(req.params);
      const detail = await getOpportunityDetail(ctx.db, id);
      if (detail === null) {
        throw new AppError('OPPORTUNITY_NOT_FOUND', `商机不存在：${id}`, { httpStatus: 404 });
      }
      const execution = detail.execution === null ? null : withActuals(detail.execution);
      return apiSuccess({ ...detail, execution });
    },
  );

  app.patch(
    `${API_PREFIX}/opportunities/:id`,
    { schema: { params: IdParamsSchema, body: UpdateOpportunityRequestSchema } },
    async (req) => {
      const { id } = IdParamsSchema.parse(req.params);
      const patch = toEditableFields(UpdateOpportunityRequestSchema.parse(req.body));
      const opportunity = await updateOpportunityFields(ctx, id, patch);
      return apiSuccess(opportunity);
    },
  );
}

// 04-scoring.md §8：详情页执行记录附带实际收益计算
function withActuals(
  execution: OpportunityExecution,
): Omit<OpportunityExecution, 'estimatedHumanHours'> & ActualResult {
  const { estimatedHumanHours, ...record } = execution;
  return { ...record, ...computeActual(execution, estimatedHumanHours) };
}

// 07 §3.1：text 录入标题取首行前 60 字
function fromText(text: string): NormalizedOpportunity {
  const firstLine = text.split('\n', 1)[0] ?? '';
  const trimmed = firstLine.trim();
  const title = (trimmed !== '' ? trimmed : text).slice(0, MAX_TITLE_FROM_TEXT).trim();
  return {
    externalId: null,
    sourceUrl: null,
    title,
    description: text,
    detailText: null,
    budgetMinCents: null,
    budgetMaxCents: null,
    budgetText: null,
    durationDays: null,
    publishedAt: null,
    deadlineAt: null,
    tags: [],
    sourceClosed: false,
  };
}

type FieldsInput = {
  title: string;
  description: string;
  budgetMinCents?: number;
  budgetMaxCents?: number;
  durationDays?: number;
  deadlineAt?: string;
  tags?: string[];
  sourceUrl?: string;
};

function fromFields(body: FieldsInput): NormalizedOpportunity {
  return {
    externalId: null,
    sourceUrl: body.sourceUrl ?? null,
    title: body.title,
    description: body.description,
    detailText: null,
    budgetMinCents: body.budgetMinCents ?? null,
    budgetMaxCents: body.budgetMaxCents ?? null,
    budgetText: null,
    durationDays: body.durationDays ?? null,
    publishedAt: null,
    deadlineAt: body.deadlineAt !== undefined ? new Date(body.deadlineAt) : null,
    tags: body.tags ?? [],
    sourceClosed: false,
  };
}

// deadlineAt 以 ISO 字符串传输，领域层用 Date
function toEditableFields(body: UpdateOpportunityRequest) {
  const { deadlineAt, ...rest } = body;
  return deadlineAt === undefined
    ? { ...rest }
    : { ...rest, deadlineAt: deadlineAt === null ? null : new Date(deadlineAt) };
}
