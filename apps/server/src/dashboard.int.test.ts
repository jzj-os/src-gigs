import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import { createDb, seedSettings, seedSource, TEST_DATABASE_URL, type Db } from '@os/core/testing';
import { SourceConfigSchema } from '@os/shared';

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
    await db.workerHeartbeat.deleteMany();
    await seedSettings(db);
    const sourceId = await seedSource(db, 'dashboard_src');
    await db.source.create({
      data: {
        code: 'dashboard_paused',
        name: '已暂停来源',
        enabled: true,
        sessionStatus: 'unknown',
        pausedReason: '连续 3 次采集失败',
        config: SourceConfigSchema.parse({}),
      },
    });

    const fresh = await seedOpportunity(db, sourceId, { title: '新建商机' });
    await seedOpportunity(db, sourceId, { title: '排队中的商机', analysisStatus: 'queued' });
    await seedOpportunity(db, sourceId, { title: '待复核的商机', analysisStatus: 'needs_review' });
    await seedOpportunity(db, sourceId, {
      title: '达标商机',
      latestScore: 80,
      latestRecommendation: 'strong_yes',
      latestHourlyCents: 50000,
    });
    await seedOpportunity(db, sourceId, {
      title: '跟进中的商机',
      status: 'following',
      latestScore: 50,
      latestRecommendation: 'maybe',
    });
    await seedOpportunity(db, sourceId, {
      title: '两小时内截止',
      status: 'watching',
      deadlineAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      latestScore: 70,
      latestRecommendation: 'yes',
    });
    await seedOpportunity(db, sourceId, {
      title: '两天后截止',
      deadlineAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
      latestScore: 60,
      latestRecommendation: 'yes',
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

  it('workerDown：无心跳或心跳超过 2 分钟 → true；新鲜心跳 → false', async () => {
    // beforeAll 未写入心跳
    let res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    expect(res.json().data.alerts.workerDown).toBe(true);

    await db.workerHeartbeat.create({
      data: { id: 'worker', beatAt: new Date(), startedAt: new Date() },
    });
    res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    expect(res.json().data.alerts.workerDown).toBe(false);

    await db.workerHeartbeat.update({
      where: { id: 'worker' },
      data: { beatAt: new Date(Date.now() - 3 * 60 * 1000) },
    });
    res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    expect(res.json().data.alerts.workerDown).toBe(true);
  });

  it('llmBudgetExceeded：当日成本达到预算 → true', async () => {
    // 当日成本 0.5（见 beforeAll）；预算 0.5 的实例 → true，预算 2.5 的实例 → false
    const tightConfig = makeTestConfig({ LLM_DAILY_BUDGET_USD: '0.5' });
    const tightApp = await buildApp({ db, config: tightConfig, boss: null });
    try {
      const tightRes = await tightApp.inject({
        method: 'GET',
        url: '/api/v1/dashboard',
        cookies: sessionCookie(tightConfig),
      });
      expect(tightRes.json().data.alerts.llmBudgetExceeded).toBe(true);
    } finally {
      await tightApp.close();
    }
    const res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    expect(res.json().data.alerts.llmBudgetExceeded).toBe(false);
  });

  it('pausedSources：只列出 pausedReason 非空的来源', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    expect(res.json().data.alerts.pausedSources).toEqual([
      { code: 'dashboard_paused', name: '已暂停来源', pausedReason: '连续 3 次采集失败' },
    ]);
  });

  it('webhookNotConfigured：未配置 WEBHOOK_URL → true，已配置 → false', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    expect(res.json().data.alerts.webhookNotConfigured).toBe(true);

    const hookConfig = makeTestConfig({
      WEBHOOK_URL: 'http://127.0.0.1:9999/hook',
      WEBHOOK_SECRET: 's'.repeat(32),
    });
    const hookApp = await buildApp({ db, config: hookConfig, boss: null });
    try {
      const hookRes = await hookApp.inject({
        method: 'GET',
        url: '/api/v1/dashboard',
        cookies: sessionCookie(hookConfig),
      });
      expect(hookRes.json().data.alerts.webhookNotConfigured).toBe(false);
    } finally {
      await hookApp.close();
    }
  });

  it('sources：返回全部来源的状态字段', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    expect(res.json().data.sources).toEqual([
      {
        code: 'dashboard_paused',
        name: '已暂停来源',
        enabled: true,
        sessionStatus: 'unknown',
        pausedReason: '连续 3 次采集失败',
        lastCollectedAt: null,
      },
      {
        code: 'dashboard_src',
        name: '来源 dashboard_src',
        enabled: true,
        sessionStatus: 'unknown',
        pausedReason: null,
        lastCollectedAt: null,
      },
    ]);
  });

  it('top：按 priority 排序返回前 5 条', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/dashboard', cookies });
    const top = res.json().data.top;
    expect(top).toHaveLength(5);
    // strong_yes 排最前，其后按分数降序
    expect(top[0].latestRecommendation).toBe('strong_yes');
    const scores = top.map((item: { latestScore: number | null }) => item.latestScore);
    expect([...scores].sort((a: number, b: number) => (b ?? 0) - (a ?? 0))).toEqual(scores);
  });
});
