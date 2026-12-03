import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import {
  createBoss,
  createManualOpportunity,
  destroyBoss,
  type Boss,
  type DomainCtx,
} from '@os/core';
import {
  clearQueue,
  createDb,
  seedSettings,
  seedSource,
  TEST_DATABASE_URL,
  type Db,
} from '@os/core/testing';

import { buildApp } from './app';
import { CSRF_HEADERS, makeTestConfig, sessionCookie } from './int-helpers';

// 07-api.md §3.1/§6：PATCH、analyze、status、execution
describe('商机操作路由（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;
  let ctx: DomainCtx;
  let boss: Boss;

  const makeOpp = async (analyze: boolean, title?: string): Promise<string> => {
    const opp = await createManualOpportunity(
      ctx,
      {
        externalId: null,
        sourceUrl: null,
        title: title ?? `待操作商机 ${Math.random()}`,
        description: '用于路由测试的商机描述，长度超过十个字',
        detailText: null,
        budgetMinCents: null,
        budgetMaxCents: null,
        budgetText: null,
        durationDays: null,
        publishedAt: null,
        deadlineAt: null,
        tags: [],
        sourceClosed: false,
      },
      { analyze },
    );
    return opp.id;
  };

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    boss = await createBoss(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config, boss });
    cookies = sessionCookie(config);
    ctx = { db, boss, actor: 'user', now: () => new Date() };

    await clearQueue(db);
    await db.executionRecord.deleteMany();
    await db.score.deleteMany();
    await db.decision.deleteMany();
    await db.analysis.deleteMany();
    await db.outboxEvent.deleteMany();
    // 先清任务再清来源：collection_tasks 外键引用 sources（与
    // opportunities-list.int.test.ts 的清理顺序一致）
    await db.collectionTask.deleteMany();
    await db.opportunity.deleteMany();
    await db.source.deleteMany();
    await db.setting.deleteMany();
    await seedSettings(db);
    await seedSource(db, 'manual');
  });

  afterAll(async () => {
    await app.close();
    await destroyBoss(boss);
    await db.$disconnect();
  });

  const inject = (method: string, url: string, payload?: object) =>
    app.inject({
      method,
      url,
      cookies,
      headers: CSRF_HEADERS,
      ...(payload === undefined ? {} : { payload }),
    });

  const UNKNOWN_ID = '00000000-0000-7000-8000-000000000000';

  describe('PATCH /opportunities/:id', () => {
    it('修改字段返回更新后的商机，userEditedFields 并入改过的字段名', async () => {
      const id = await makeOpp(false);
      const res = await inject('PATCH', `/api/v1/opportunities/${id}`, {
        title: '改名后的标题',
        tags: ['新标签'],
        deadlineAt: '2027-01-15T00:00:00.000Z',
      });
      expect(res.statusCode).toBe(200);
      const data = res.json().data;
      expect(data.title).toBe('改名后的标题');
      expect(data.userEditedFields).toEqual(
        expect.arrayContaining(['title', 'tags', 'deadlineAt']),
      );
      expect(data.deadlineAt).toBe('2027-01-15T00:00:00.000Z');
    });

    it('改 category 时 categoryByUser=true', async () => {
      const id = await makeOpp(false);
      const res = await inject('PATCH', `/api/v1/opportunities/${id}`, { category: 'development' });
      expect(res.statusCode).toBe(200);
      expect(res.json().data.categoryByUser).toBe(true);
    });

    it('deadlineAt 传 null 清空截止时间', async () => {
      const id = await makeOpp(false);
      await inject('PATCH', `/api/v1/opportunities/${id}`, {
        deadlineAt: '2027-01-15T00:00:00.000Z',
      });
      const res = await inject('PATCH', `/api/v1/opportunities/${id}`, { deadlineAt: null });
      expect(res.statusCode).toBe(200);
      expect(res.json().data.deadlineAt).toBeNull();
    });

    it('包含未知字段返回 400 VALIDATION_ERROR', async () => {
      const id = await makeOpp(false);
      const res = await inject('PATCH', `/api/v1/opportunities/${id}`, { status: 'accepted' });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    });

    it('商机不存在返回 404', async () => {
      const res = await inject('PATCH', `/api/v1/opportunities/${UNKNOWN_ID}`, { title: 'x' });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('POST /opportunities/:id/analyze', () => {
    it('返回 202 并入队 analysis', async () => {
      await clearQueue(db);
      const id = await makeOpp(false); // analyze=false → none，可走完整入队路径
      const res = await inject('POST', `/api/v1/opportunities/${id}/analyze`, {});
      expect(res.statusCode).toBe(202);
      expect(res.json().success).toBe(true);
      const rows = await db.$queryRaw<Array<{ count: bigint }>>`
        SELECT count(*) AS count FROM pgboss.job WHERE name = 'analysis'`;
      expect(Number(rows[0]?.count ?? 0)).toBe(1);
    });

    it('已 queued/running 时重复请求仍 202 且不重复入队', async () => {
      await clearQueue(db);
      const id = await makeOpp(false);
      await inject('POST', `/api/v1/opportunities/${id}/analyze`, {});
      const second = await inject('POST', `/api/v1/opportunities/${id}/analyze`, {});
      expect(second.statusCode).toBe(202);
      const rows = await db.$queryRaw<Array<{ count: bigint }>>`
        SELECT count(*) AS count FROM pgboss.job WHERE name = 'analysis'`;
      expect(Number(rows[0]?.count ?? 0)).toBe(1);
    });

    it('forceCategory 透传给领域服务', async () => {
      await clearQueue(db);
      const id = await makeOpp(false);
      const res = await inject('POST', `/api/v1/opportunities/${id}/analyze`, {
        forceCategory: 'automation',
      });
      expect(res.statusCode).toBe(202);
    });

    it('商机不存在返回 404', async () => {
      const res = await inject('POST', `/api/v1/opportunities/${UNKNOWN_ID}/analyze`, {});
      expect(res.statusCode).toBe(404);
    });
  });

  describe('POST /opportunities/:id/status', () => {
    it('合法转换返回 200，decision 的 actor 为 user', async () => {
      const id = await makeOpp(false);
      const res = await inject('POST', `/api/v1/opportunities/${id}/status`, {
        to: 'following',
        reason: 'good_fit',
        notes: '优先跟进',
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data.status).toBe('following');
      const decision = await db.decision.findFirstOrThrow({ where: { opportunityId: id } });
      expect(decision.actor).toBe('user');
      expect(decision.reason).toBe('good_fit');
    });

    it('reason 不属于 DECISION_REASONS[to] 返回 400', async () => {
      const id = await makeOpp(false);
      const res = await inject('POST', `/api/v1/opportunities/${id}/status`, {
        to: 'watching',
        reason: 'good_fit', // watching 只允许 need_more_info/waiting_client/other
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    });

    it('非法状态转换返回 409 INVALID_TRANSITION', async () => {
      const id = await makeOpp(false);
      const res = await inject('POST', `/api/v1/opportunities/${id}/status`, { to: 'completed' });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('INVALID_TRANSITION');
    });

    it('商机不存在返回 404', async () => {
      const res = await inject('POST', `/api/v1/opportunities/${UNKNOWN_ID}/status`, {
        to: 'following',
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('PUT /opportunities/:id/execution', () => {
    it('accepted 状态允许 upsert 执行记录', async () => {
      const id = await makeOpp(false);
      await inject('POST', `/api/v1/opportunities/${id}/status`, { to: 'accepted' });
      const res = await inject('PUT', `/api/v1/opportunities/${id}/execution`, {
        contractCents: 800000,
        platformFeeCents: 80000,
        actualHours: 12,
        deliveryStatus: 'in_progress',
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data.contractCents).toBe(800000);
      const stored = await db.executionRecord.findUniqueOrThrow({ where: { opportunityId: id } });
      expect(stored.actualHours).toBe(12);
    });

    it('completed 状态也允许更新执行记录', async () => {
      const id = await makeOpp(false);
      await inject('POST', `/api/v1/opportunities/${id}/status`, { to: 'accepted' });
      await inject('PUT', `/api/v1/opportunities/${id}/execution`, { deliveryStatus: 'delivered' });
      await inject('POST', `/api/v1/opportunities/${id}/status`, { to: 'completed' });
      const res = await inject('PUT', `/api/v1/opportunities/${id}/execution`, { actualHours: 20 });
      expect(res.statusCode).toBe(200);
    });

    it('status 为 new 时返回 409', async () => {
      const id = await makeOpp(false);
      const res = await inject('PUT', `/api/v1/opportunities/${id}/execution`, { actualHours: 1 });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('INVALID_TRANSITION');
    });

    it('商机不存在返回 404', async () => {
      const res = await inject('PUT', `/api/v1/opportunities/${UNKNOWN_ID}/execution`, {
        actualHours: 1,
      });
      expect(res.statusCode).toBe(404);
    });
  });
});
