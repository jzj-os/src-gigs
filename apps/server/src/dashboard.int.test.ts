import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import { createDb, seedSettings, seedSource, TEST_DATABASE_URL, type Db } from '@os/core/testing';

import { buildApp } from './app';
import { makeTestConfig, seedOpportunity, sessionCookie } from './int-helpers';

// 07-api.md §3.3：GET /dashboard 的 counts 与 LLM 花费（alerts/sources/top 留 T-15）
describe('GET /api/v1/dashboard（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig({ LLM_DAILY_BUDGET_USD: '2.5' });
    app = await buildApp({ db, config, boss: null });
    cookies = sessionCookie(config);

    await db.executionRecord.deleteMany();
    await db.score.deleteMany();
    await db.decision.deleteMany();
    await db.analysis.deleteMany();
    await db.outboxEvent.deleteMany();
    await db.opportunity.deleteMany();
    await db.source.deleteMany();
    await db.setting.deleteMany();
    await seedSettings(db);
    const sourceId = await seedSource(db, 'dashboard_src');

    const fresh = await seedOpportunity(db, sourceId, { title: '新建商机' });
    await seedOpportunity(db, sourceId, { title: '排队中的商机', analysisStatus: 'queued' });
    await seedOpportunity(db, sourceId, { title: '待复核的商机', analysisStatus: 'needs_review' });
    await seedOpportunity(db, sourceId, { title: '达标商机', latestScore: 80 });
    await seedOpportunity(db, sourceId, { title: '跟进中的商机', status: 'following' });
    await seedOpportunity(db, sourceId, {
      title: '两小时内截止',
      status: 'watching',
      deadlineAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
    });
    await seedOpportunity(db, sourceId, {
      title: '两天后截止',
      deadlineAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    });
    await seedOpportunity(db, sourceId, {
      title: '一小时前已过截止',
      deadlineAt: new Date(Date.now() - 60 * 60 * 1000),
    });
    await seedOpportunity(db, sourceId, {
      title: '已拒绝但快截止',
      status: 'rejected',
      deadlineAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
    });

    // 当日 LLM 花费：两笔各 0.25 美元
    for (let i = 0; i < 2; i += 1) {
      await db.analysis.create({
        data: {
          opportunityId: fresh.id,
          type: 'project',
          userPrompt: 'p',
          modelId: 'fake',
          skillVersion: 'project-scout@1.0.0',
          promptHash: 'h',
          costUsd: 0.25,
        },
      });
    }
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('返回 counts 六项统计与 LLM 当日花费/预算', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.counts).toEqual({
      todayNew: 9,
      pendingAnalysis: 1,
      needsReview: 1,
      qualified: 1,
      following: 1,
      expiringSoon: 1,
    });
    expect(body.data.llmCostTodayUsd).toBeCloseTo(0.5);
    expect(body.data.llmBudgetUsd).toBe(2.5);
  });

  it('alerts/sources/top 先返回默认值（T-15 补齐）', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    const data = res.json().data;
    expect(data.alerts).toEqual({
      workerDown: false,
      llmBudgetExceeded: false,
      pausedSources: [],
      webhookNotConfigured: true,
    });
    expect(data.sources).toEqual([]);
    expect(data.top).toEqual([]);
  });
});
