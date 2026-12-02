import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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

// 07-api.md §3.1 + 06-collector.md §8：POST /opportunities { kind: 'url' } 链接录入。
// 匹配到来源且已登录 → 入队 collection(trigger=url) 返回 202；
// 未识别 / 来源未启用 / 未登录 → 422 URL_NOT_COLLECTABLE（message 区分原因）。

// T-13：URL 规则校正后，客栈订单 URL 为 job.proginn.com 的 /d/<hex> 形式
const KNOWN_URL = 'https://job.proginn.com/d/668899aa2730';

describe('POST /api/v1/opportunities kind=url（集成）', () => {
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

  const collectionJobs = async (): Promise<Array<Record<string, unknown>>> => {
    const rows = await db.$queryRaw<Array<{ data: unknown }>>`
      SELECT data FROM pgboss.job WHERE name = 'collection'
    `;
    return rows.map((row) => row.data as Record<string, unknown>);
  };

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    boss = await createBoss(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config, boss });
    cookies = sessionCookie(config);
  });

  beforeEach(async () => {
    await clearQueue(db);
    await db.analysis.deleteMany();
    await db.outboxEvent.deleteMany();
    await db.opportunity.deleteMany();
    await db.source.deleteMany();
    await db.setting.deleteMany();
    await seedSettings(db);
  });

  afterAll(async () => {
    await app.close();
    await destroyBoss(boss);
    await db.$disconnect();
  });

  it('识别到已启用且已登录的来源 → 202 并入队 collection(trigger=url)', async () => {
    await seedSource(db, 'programmer_inn');
    await db.source.update({
      where: { code: 'programmer_inn' },
      data: { sessionStatus: 'logged_in' },
    });

    const { status, body } = await create({ kind: 'url', url: KNOWN_URL });

    expect(status).toBe(202);
    expect(body.success).toBe(true);
    const jobs = await collectionJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceCode: 'programmer_inn',
      trigger: 'url',
      url: KNOWN_URL,
    });
  });

  it('无法识别的 URL → 422 URL_NOT_COLLECTABLE', async () => {
    const { status, body } = await create({
      kind: 'url',
      url: 'https://example.com/job/668899',
    });
    expect(status).toBe(422);
    expect(body.error.code).toBe('URL_NOT_COLLECTABLE');
  });

  it('来源未启用 → 422，message 说明未启用', async () => {
    await seedSource(db, 'programmer_inn');
    await db.source.update({
      where: { code: 'programmer_inn' },
      data: { enabled: false, sessionStatus: 'logged_in' },
    });

    const { status, body } = await create({ kind: 'url', url: KNOWN_URL });

    expect(status).toBe(422);
    expect(body.error.code).toBe('URL_NOT_COLLECTABLE');
    expect(body.error.message).toContain('未启用');
  });

  it('来源未登录 → 422，message 提示先登录', async () => {
    await seedSource(db, 'programmer_inn');
    await db.source.update({
      where: { code: 'programmer_inn' },
      data: { sessionStatus: 'logged_out' },
    });

    const { status, body } = await create({ kind: 'url', url: KNOWN_URL });

    expect(status).toBe(422);
    expect(body.error.code).toBe('URL_NOT_COLLECTABLE');
    expect(body.error.message).toContain('source:login');
  });

  it('来源不存在（未种子）→ 422', async () => {
    const { status } = await create({ kind: 'url', url: KNOWN_URL });
    expect(status).toBe(422);
  });
});
