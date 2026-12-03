import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedSettings, type Db } from '@os/core/testing';

import {
  createSource,
  createTestDb,
  makeTestConfig,
  seedOpportunity,
  sessionCookie,
} from './int-helpers';

// GET /opportunities/funnel-stats：原始抓到/保留/淘汰漏斗
describe('GET /api/v1/opportunities/funnel-stats（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;

  const get = async (query = '') => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/opportunities/funnel-stats${query}`,
      cookies,
    });
    return { status: res.statusCode, body: res.json() };
  };

  beforeAll(async () => {
    db = await createTestDb();
    const config = makeTestConfig();
    const { buildApp } = await import('./app');
    app = await buildApp({ db, config, boss: null });
    cookies = sessionCookie(config);

    await db.executionRecord.deleteMany();
    await db.score.deleteMany();
    await db.decision.deleteMany();
    await db.analysis.deleteMany();
    await db.outboxEvent.deleteMany();
    await db.collectionTask.deleteMany();
    await db.opportunity.deleteMany();
    await db.source.deleteMany();
    await db.setting.deleteMany();
    await seedSettings(db);

    const sourceAId = await createSource(db, { code: 'source_a' });
    const sourceBId = await createSource(db, { code: 'source_b' });
    await seedOpportunity(db, sourceAId, { status: 'new', title: '岗位一' });
    await seedOpportunity(db, sourceAId, { status: 'watching', title: '岗位二' });
    await seedOpportunity(db, sourceAId, { status: 'rejected', title: '岗位三' });
    await seedOpportunity(db, sourceBId, { status: 'new', title: '岗位四' });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('按来源返回 total/kept/rejected', async () => {
    const { status, body } = await get('?source=source_a');
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toEqual({ total: 3, kept: 2, rejected: 1 });
  });

  it('不传 source 时统计全部', async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.data).toEqual({ total: 4, kept: 3, rejected: 1 });
  });

  it('非法 source 参数 400', async () => {
    const { status } = await get('?source=');
    expect(status).toBe(400);
  });
});
