import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import type { Boss } from '@os/core';
import { SourceConfigSchema } from '@os/shared';
import {
  clearQueue,
  clearTables,
  createDb,
  seedSettings,
  TEST_DATABASE_URL,
  type Db,
} from '@os/core/testing';

import { buildApp } from './app';
import { CSRF_HEADERS, createSource, makeTestConfig, sessionCookie } from './int-helpers';

// 07-api.md §3.2：GET /sources、PATCH /sources/:code、collect、resume
describe('GET /sources（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config });
    cookies = sessionCookie(config);
    await clearQueue(db);
    await clearTables(db);
    await seedSettings(db);
    await db.source.create({
      data: { code: 'programmer_inn', name: '程序员客栈', config: SourceConfigSchema.parse({}) },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('未登录返回 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/sources' });
    expect(res.statusCode).toBe(401);
  });

  it('返回来源列表，含配置与会话状态', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/sources', cookies });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: Array<Record<string, unknown>> };
    const source = body.data.find((s) => s.code === 'programmer_inn');
    expect(source).toMatchObject({
      code: 'programmer_inn',
      name: '程序员客栈',
      enabled: false,
      scheduleEnabled: false,
      sessionStatus: 'unknown',
      pausedReason: null,
    });
    expect(source?.config).toMatchObject({ maxItemsPerRun: 20 });
    expect(source?.recentTasks).toEqual([]);
  });

  it('包含最近 5 次采集任务（按开始时间倒序）', async () => {
    const source = await db.source.findUniqueOrThrow({ where: { code: 'programmer_inn' } });
    const base = {
      sourceId: source.id,
      trigger: 'schedule',
      status: 'succeeded' as const,
      itemsFound: 3,
      itemsCreated: 2,
      itemsUpdated: 1,
      itemsSkipped: 0,
      detailFailed: 0,
    };
    for (let i = 0; i < 7; i += 1) {
      await db.collectionTask.create({ data: { ...base, startedAt: new Date(2026, 0, i + 1) } });
    }
    const res = await app.inject({ method: 'GET', url: '/api/v1/sources', cookies });
    const body = res.json() as {
      data: Array<{ code: string; recentTasks: Array<{ startedAt: string; itemsFound: number }> }>;
    };
    const tasks = body.data.find((s) => s.code === 'programmer_inn')?.recentTasks ?? [];
    expect(tasks).toHaveLength(5);
    const times = tasks.map((t) => new Date(t.startedAt).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(tasks[0]?.itemsFound).toBe(3);
  });
});

describe('PATCH /sources/:code（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config });
    cookies = sessionCookie(config);
    await clearQueue(db);
    await clearTables(db);
    await seedSettings(db);
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('只更新显式传入的字段：enabled=false 不改动 scheduleEnabled', async () => {
    const id = await createSource(db, { code: 'src_patch' });
    await db.source.update({ where: { id }, data: { enabled: true, scheduleEnabled: true } });
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/sources/src_patch',
      cookies,
      headers: CSRF_HEADERS,
      payload: { enabled: false },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: { enabled: boolean; scheduleEnabled: boolean } };
    expect(body.data.enabled).toBe(false);
    expect(body.data.scheduleEnabled).toBe(true);
  });

  it('config 用 SourceConfigSchema 校验并保存', async () => {
    await createSource(db, { code: 'src_cfg' });
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/sources/src_cfg',
      cookies,
      headers: CSRF_HEADERS,
      payload: { config: { listUrls: ['https://example.com/jobs'], maxItemsPerRun: 50 } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: { config: Record<string, unknown> } };
    expect(body.data.config).toMatchObject({
      listUrls: ['https://example.com/jobs'],
      maxItemsPerRun: 50,
      maxPagesPerRun: 30,
    });
  });

  it('config 不合法返回 400 VALIDATION_ERROR', async () => {
    await createSource(db, { code: 'src_bad' });
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/sources/src_bad',
      cookies,
      headers: CSRF_HEADERS,
      payload: { config: { listUrls: ['not-a-url'] } },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('来源不存在返回 404 SOURCE_NOT_FOUND', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/sources/nope',
      cookies,
      headers: CSRF_HEADERS,
      payload: { enabled: true },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('SOURCE_NOT_FOUND');
  });
});

describe('POST /sources/:code/collect（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;
  let bossDeps: { boss: Boss | null };

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    const { createBoss } = await import('@os/core');
    const boss = await createBoss(TEST_DATABASE_URL);
    bossDeps = { boss };
    app = await buildApp({ db, config, boss });
    cookies = sessionCookie(config);
    await clearQueue(db);
    await clearTables(db);
    await seedSettings(db);
  });

  afterAll(async () => {
    await app.close();
    if (bossDeps.boss !== null) {
      const { destroyBoss } = await import('@os/core');
      await destroyBoss(bossDeps.boss);
    }
    await db.$disconnect();
  });

  it('启用且已配置的来源入队 collection 并返回 202', async () => {
    const id = await createSource(db, { code: 'src_collect', enabled: true });
    await db.source.update({
      where: { id },
      data: {
        sessionStatus: 'logged_in',
        config: SourceConfigSchema.parse({ listUrls: ['https://example.com/list'] }),
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/sources/src_collect/collect',
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(202);
    expect(res.json().data).toEqual({ queued: true });
    const jobs = await db.$queryRaw<Array<{ name: string; data: unknown }>>`
      SELECT name, data FROM pgboss.job WHERE name = 'collection'
    `;
    expect(jobs[0]?.data).toMatchObject({ sourceCode: 'src_collect', trigger: 'manual' });
  });

  it('未启用返回 409 SOURCE_DISABLED', async () => {
    await createSource(db, { code: 'src_off' });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/sources/src_off/collect',
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('SOURCE_DISABLED');
  });

  it('已暂停返回 409 SOURCE_PAUSED', async () => {
    const id = await createSource(db, { code: 'src_paused', enabled: true });
    await db.source.update({
      where: { id },
      data: { pausedReason: '登录已失效' },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/sources/src_paused/collect',
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('SOURCE_PAUSED');
  });

  it('listUrls 为空返回 409 SOURCE_NOT_CONFIGURED', async () => {
    await createSource(db, { code: 'src_noconf', enabled: true });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/sources/src_noconf/collect',
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('SOURCE_NOT_CONFIGURED');
  });

  it('manual 来源不可采集，返回 409 SOURCE_DISABLED', async () => {
    await createSource(db, { code: 'manual', enabled: true });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/sources/manual/collect',
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(409);
    const body = res.json() as { error: { code: string; message: string } };
    expect(body.error.code).toBe('SOURCE_DISABLED');
    expect(body.error.message).toContain('手动录入来源不支持采集');
  });

  it('来源不存在返回 404', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/sources/nope/collect',
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /sources/:code/resume（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config });
    cookies = sessionCookie(config);
    await clearTables(db);
    await seedSettings(db);
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('清除暂停原因并重置连续失败计数', async () => {
    const id = await createSource(db, { code: 'src_resume', enabled: true });
    await db.source.update({
      where: { id },
      data: { pausedReason: '连续失败 3 次', consecutiveFailures: 3, sessionStatus: 'logged_out' },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/sources/src_resume/resume',
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: { pausedReason: string | null } };
    expect(body.data.pausedReason).toBeNull();
    const source = await db.source.findUniqueOrThrow({ where: { code: 'src_resume' } });
    expect(source.consecutiveFailures).toBe(0);
  });

  it('来源不存在返回 404', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/sources/nope/resume',
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('SOURCE_NOT_FOUND');
  });
});
