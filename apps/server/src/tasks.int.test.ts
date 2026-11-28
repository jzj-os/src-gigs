import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import {
  clearQueue,
  clearTables,
  createDb,
  seedSettings,
  TEST_DATABASE_URL,
  type Db,
} from '@os/core/testing';

import { buildApp } from './app';
import {
  CSRF_HEADERS,
  createSource,
  makeTestConfig,
  seedOpportunity,
  sessionCookie,
} from './int-helpers';

// 07-api.md §3.3：GET /collection-tasks、/analyses、/outbox-events、POST /outbox-events/:id/retry

async function setup(db: Db): Promise<void> {
  await clearQueue(db);
  await clearTables(db);
  await seedSettings(db);
}

describe('GET /collection-tasks（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config });
    cookies = sessionCookie(config);
    await setup(db);
    const sourceId = await createSource(db, { code: 'src_task' });
    await db.collectionTask.create({
      data: {
        sourceId,
        trigger: 'schedule',
        status: 'succeeded',
        itemsFound: 5,
        itemsCreated: 3,
        itemsUpdated: 1,
        itemsSkipped: 1,
        pagesVisited: 2,
        startedAt: new Date(2026, 0, 1),
        finishedAt: new Date(2026, 0, 1, 0, 5),
      },
    });
    await db.collectionTask.create({
      data: { sourceId, trigger: 'manual', status: 'running', startedAt: new Date(2026, 0, 2) },
    });
    const other = await createSource(db, { code: 'other_src' });
    await db.collectionTask.create({
      data: {
        sourceId: other,
        trigger: 'manual',
        status: 'failed',
        startedAt: new Date(2026, 0, 3),
      },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('返回任务列表（倒序），附来源编码与名称', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/collection-tasks', cookies });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: Array<Record<string, unknown>>; meta: { total: number } };
    expect(body.meta.total).toBe(3);
    const first = body.data[0];
    expect(first).toMatchObject({ sourceCode: 'other_src', status: 'failed', trigger: 'manual' });
    expect(first?.sourceName).toBe('测试来源 2');
  });

  it('sourceCode 与 status 筛选生效', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/collection-tasks?sourceCode=src_task&status=running',
      cookies,
    });
    const body = res.json() as { data: Array<Record<string, unknown>>; meta: { total: number } };
    expect(body.meta.total).toBe(1);
    expect(body.data[0]).toMatchObject({ sourceCode: 'src_task', status: 'running' });
  });

  it('page 分页', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/collection-tasks?page=2',
      cookies,
    });
    const body = res.json() as { data: unknown[]; meta: { total: number } };
    expect(body.meta.total).toBe(3);
    expect(body.data).toHaveLength(0);
  });
});

describe('GET /analyses（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config });
    cookies = sessionCookie(config);
    await setup(db);
    const sourceId = await createSource(db, { code: 'src_analysis' });
    const { id } = await seedOpportunity(db, sourceId, { title: '被分析的商机' });
    await db.analysis.create({
      data: {
        opportunityId: id,
        type: 'project',
        status: 'succeeded',
        userPrompt: 'p',
        modelId: 'fake',
        skillVersion: 'project-scout@1.0.0',
        promptHash: 'h',
        attempts: 2,
        costUsd: 0.05,
        durationMs: 1500,
      },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('返回分析列表，附商机标题', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/analyses', cookies });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: Array<Record<string, unknown>>; meta: { total: number } };
    expect(body.meta.total).toBe(1);
    expect(body.data[0]).toMatchObject({
      opportunityTitle: '被分析的商机',
      type: 'project',
      status: 'succeeded',
      attempts: 2,
    });
  });

  it('status 筛选与 page 分页', async () => {
    const failed = await app.inject({
      method: 'GET',
      url: '/api/v1/analyses?status=failed',
      cookies,
    });
    expect((failed.json() as { meta: { total: number } }).meta.total).toBe(0);
    const page2 = await app.inject({ method: 'GET', url: '/api/v1/analyses?page=2', cookies });
    expect((page2.json() as { data: unknown[] }).data).toHaveLength(0);
  });

  it('非法 status 返回 400', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/analyses?status=bogus', cookies });
    expect(res.statusCode).toBe(400);
  });
});

describe('GET /outbox-events 与 retry（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config });
    cookies = sessionCookie(config);
    await setup(db);
    const sourceId = await createSource(db, { code: 'src_outbox' });
    const { id } = await seedOpportunity(db, sourceId, { title: '通知关联商机' });
    await db.outboxEvent.create({
      data: { eventType: 'opportunity.new', entityId: id, payload: {}, status: 'pending' },
    });
    await db.outboxEvent.create({
      data: {
        eventType: 'opportunity.qualified',
        entityId: id,
        payload: {},
        status: 'dead',
        attempts: 5,
        nextRetryAt: new Date(2026, 0, 5),
        lastError: 'connect refused',
      },
    });
    await db.outboxEvent.create({
      data: { eventType: 'collector.failed', entityId: sourceId, payload: {}, status: 'sent' },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('返回事件列表（倒序），附关联商机标题', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/outbox-events', cookies });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: Array<Record<string, unknown>>; meta: { total: number } };
    expect(body.meta.total).toBe(3);
    const dead = body.data.find((e) => e.status === 'dead');
    expect(dead).toMatchObject({
      eventType: 'opportunity.qualified',
      opportunityTitle: '通知关联商机',
      attempts: 5,
    });
    expect(dead?.nextRetryAt).not.toBeNull();
  });

  it('status 筛选生效', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/outbox-events?status=dead',
      cookies,
    });
    const body = res.json() as { data: unknown[]; meta: { total: number } };
    expect(body.meta.total).toBe(1);
  });

  it('retry 将 dead 重置为 pending，nextRetryAt 清空，attempts 保持', async () => {
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/outbox-events?status=dead',
      cookies,
    });
    const body = list.json() as { data: Array<{ id: string }> };
    const id = body.data[0]?.id ?? '';
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/outbox-events/${id}/retry`,
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(200);
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('pending');
    expect(row.attempts).toBe(5);
    expect(row.nextRetryAt).toBeNull();
  });

  it('非 dead 事件 retry 返回 409', async () => {
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/outbox-events?status=sent',
      cookies,
    });
    const body = list.json() as { data: Array<{ id: string }> };
    const id = body.data[0]?.id ?? '';
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/outbox-events/${id}/retry`,
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('INVALID_TRANSITION');
  });

  it('retry 不存在的事件返回 404', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/outbox-events/00000000-0000-7000-8000-000000000000/retry`,
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(404);
  });
});
