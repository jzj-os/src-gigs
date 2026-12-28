import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import { createDb, seedSettings, seedSource, TEST_DATABASE_URL, type Db } from '@os/core/testing';

import { buildApp } from './app';
import { makeTestConfig, seedOpportunity, sessionCookie } from './int-helpers';

// 07-api.md §3.3：GET /analytics 路由（查询参数校验、信封、默认时间范围）
describe('GET /api/v1/analytics（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;
  // 路由用真实时钟（new Date()），测试数据也必须相对真实「现在」生成：
  // 固定时钟在 2026-12-19 之后落到 30 天窗口之外，用例必然失败
  const NOW = new Date();
  const DAY_MS = 24 * 60 * 60 * 1000;

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config, boss: null });
    cookies = sessionCookie(config);

    await db.executionRecord.deleteMany();
    await db.score.deleteMany();
    await db.decision.deleteMany();
    await db.analysis.deleteMany();
    await db.opportunity.deleteMany();
    await db.source.deleteMany();
    await db.setting.deleteMany();
    await seedSettings(db);
    const sourceId = await seedSource(db, 'analytics_src');

    // 已接单且在 90 天窗口内
    const accepted = await seedOpportunity(db, sourceId, {
      title: '已接单商机',
      status: 'accepted',
      analysisStatus: 'done',
      category: 'development',
    });
    await db.opportunity.update({
      where: { id: accepted.id },
      data: { createdAt: new Date(NOW.getTime() - 10 * DAY_MS) },
    });
    await db.executionRecord.create({
      data: { opportunityId: accepted.id, contractCents: 800000, actualHours: 14 },
    });

    // 30 天窗口之外、90 天之内：只在 timeRange=90 出现
    const older = await seedOpportunity(db, sourceId, {
      title: '较早的商机',
      analysisStatus: 'done',
    });
    await db.opportunity.update({
      where: { id: older.id },
      data: { createdAt: new Date(NOW.getTime() - 60 * DAY_MS) },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('未登录返回 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/analytics' });
    expect(res.statusCode).toBe(401);
  });

  it('默认 timeRange=90，返回信封内的指标', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/analytics', cookies });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as {
      success: boolean;
      data: {
        totals: {
          analyzedCount: number;
          acceptedCount: number;
          totalContractCents: number;
          totalActualHours: number | null;
          avgActualHourlyCents: number | null;
          avgHoursDeviation: number | null;
        };
        byCategory: Array<{ category: string; analyzedCount: number }>;
      };
    };
    expect(body.success).toBe(true);
    expect(body.data.totals.analyzedCount).toBe(2);
    expect(body.data.totals.acceptedCount).toBe(1);
    expect(body.data.totals.totalContractCents).toBe(800000);
    expect(body.data.totals.totalActualHours).toBe(14);
    expect(body.data.totals.avgActualHourlyCents).not.toBeNull();
    expect(body.data.byCategory.map((r) => r.category)).toContain('development');
  });

  it('timeRange=30 过滤掉窗口外商机', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/analytics?timeRange=30',
      cookies,
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { data: { totals: { analyzedCount: number } } };
    expect(body.data.totals.analyzedCount).toBe(1);
  });

  it('不支持的 timeRange 返回 400', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/analytics?timeRange=60',
      cookies,
    });
    expect(res.statusCode).toBe(400);
  });
});
