import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import { createBoss, destroyBoss, type Boss } from '@os/core';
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

// 07-api.md §3.1/§6：POST /opportunities 手动录入（三种 kind）与 text 标题提取
describe('POST /api/v1/opportunities（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;
  let boss: Boss;

  const create = async (payload: object) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/opportunities',
      cookies,
      headers: CSRF_HEADERS,
      payload,
    });
    return { status: res.statusCode, body: res.json() };
  };

  const analysisJobCount = async (): Promise<number> => {
    const rows = await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*) AS count FROM pgboss.job WHERE name = 'analysis'
    `;
    const first = rows[0];
    return first === undefined ? 0 : Number(first.count);
  };

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    boss = await createBoss(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config, boss });
    cookies = sessionCookie(config);
    await clearTablesForTest();
  });

  async function clearTablesForTest(): Promise<void> {
    await clearQueue(db);
    await db.executionRecord.deleteMany();
    await db.score.deleteMany();
    await db.decision.deleteMany();
    await db.analysis.deleteMany();
    await db.outboxEvent.deleteMany();
    await db.opportunity.deleteMany();
    await db.source.deleteMany();
    await db.setting.deleteMany();
    await seedSettings(db);
    await seedSource(db, 'manual');
  }

  afterAll(async () => {
    await app.close();
    await destroyBoss(boss);
    await db.$disconnect();
  });

  it('kind=url 返回 422 URL_NOT_COLLECTABLE（T-14 实现采集）', async () => {
    const { status, body } = await create({ kind: 'url', url: 'https://example.com/job/1' });
    expect(status).toBe(422);
    expect(body.error.code).toBe('URL_NOT_COLLECTABLE');
  });

  it('kind=text 返回 201，标题取首行前 60 字，description 为原文', async () => {
    const longFirstLine = '需要开发一套电商后台管理系统'.padEnd(70, '字');
    const text = `${longFirstLine}\n第二行详细需求`;
    const { status, body } = await create({ kind: 'text', text });

    expect(status).toBe(201);
    expect(body.success).toBe(true);
    expect(body.data.title).toBe(longFirstLine.slice(0, 60));
    expect(body.data.description).toBe(text);
    expect(body.data.status).toBe('new');
    expect(body.data.analysisStatus).toBe('queued');
    expect(await analysisJobCount()).toBe(1);
  });

  it('kind=text 首行为空行时标题回退为正文前 60 字', async () => {
    const text = '  \n这是从第二行开始的实际需求描述，长度超过十个字';
    const { body } = await create({ kind: 'text', text });
    expect(body.data.title).toBe(text.trim().slice(0, 60));
  });

  it.each([
    ['太短', '太短'],
    ['超长', '字'.repeat(20001)],
  ])('kind=text %s 返回 400 VALIDATION_ERROR', async (_name, text) => {
    const { status, body } = await create({ kind: 'text', text });
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('kind=fields 返回 201 并持久化全部可写字段', async () => {
    await clearQueue(db);
    const payload = {
      kind: 'fields',
      title: '客户管理小程序开发',
      description: '微信小程序，前后端分离，工期一个月',
      budgetMinCents: 500000,
      budgetMaxCents: 1000000,
      durationDays: 30,
      deadlineAt: '2026-12-31T00:00:00.000Z',
      tags: ['小程序', '微信'],
      sourceUrl: 'https://example.com/job/fields-1',
    };
    const { status, body } = await create(payload);

    expect(status).toBe(201);
    expect(body.data.title).toBe(payload.title);
    expect(body.data.budgetMinCents).toBe(500000);
    expect(body.data.budgetMaxCents).toBe(1000000);
    expect(body.data.durationDays).toBe(30);
    expect(body.data.deadlineAt).toBe('2026-12-31T00:00:00.000Z');
    expect(body.data.tags).toEqual(['小程序', '微信']);
    expect(body.data.sourceUrl).toBe(payload.sourceUrl);
    expect(body.data.analysisStatus).toBe('queued');
    const stored = await db.opportunity.findFirstOrThrow({ where: { title: payload.title } });
    expect(stored.deadlineAt?.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(await analysisJobCount()).toBe(1);
  });

  it('analyze=false 时 analysisStatus=none 且不入队', async () => {
    await clearQueue(db);
    const { status, body } = await create({
      kind: 'fields',
      title: '不分析的手动记录',
      description: '仅存档，不触发分析',
      analyze: false,
    });
    expect(status).toBe(201);
    expect(body.data.analysisStatus).toBe('none');
    expect(await analysisJobCount()).toBe(0);
  });

  it('未知 kind 返回 400 VALIDATION_ERROR', async () => {
    const { status, body } = await create({ kind: 'fax', content: 'x' });
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });
});
