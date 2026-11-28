import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { AppConfig } from '@os/core';
import {
  createDb,
  makeOpportunityInput,
  TEST_DATABASE_URL,
  clearTables,
  type Db,
} from '@os/core/testing';

import { buildApp, type AppDeps } from './app';
import { CSRF_HEADERS, makeTestConfig } from './int-helpers';

// 07-api.md §3.5：集成接口。
// top：?limit 默认 5，priority 排序，仅 status IN (new, following, watching)；
// 摘要视图不含完整描述；status 的 to 只允许 following/watching/rejected，actor='integration'。

const TOKEN = 't'.repeat(32);
const CSRF = CSRF_HEADERS as Record<string, string>;

describe('集成接口（集成）', () => {
  let db: Db;
  let config: AppConfig;
  let deps: AppDeps;
  let sourceId = '';

  beforeAll(async () => {
    config = makeTestConfig({ INTEGRATION_TOKEN: TOKEN });
    db = createDb(TEST_DATABASE_URL);
    deps = { db, config };
  });

  beforeEach(async () => {
    await clearTables(db);
    sourceId = (
      await db.source.create({
        data: {
          code: 'manual',
          name: '手动录入',
          config: {
            listUrls: [],
            maxItemsPerRun: 20,
            maxPagesPerRun: 30,
            minIntervalMs: 3000,
            scheduleCron: '',
          },
        },
      })
    ).id;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  async function seedOpportunity(
    fields: Partial<{
      title: string;
      status: 'new' | 'following' | 'watching' | 'accepted' | 'rejected' | 'completed';
      latestScore: number | null;
      latestRecommendation: 'strong_yes' | 'yes' | 'maybe' | 'no' | null;
      publishedAt: Date | null;
    }> = {},
  ): Promise<string> {
    const base = makeOpportunityInput(sourceId, { title: fields.title });
    const created = await db.opportunity.create({ data: base });
    const rest = { ...fields };
    delete rest.title;
    await db.opportunity.update({ where: { id: created.id }, data: rest });
    return created.id;
  }

  it('top：默认 limit 5，仅活跃状态，priority 排序', async () => {
    const app = await buildApp(deps);
    // priority：strong_yes > yes > maybe > 未分析 > no，同档按 latest_score DESC
    const accepted = await seedOpportunity({
      status: 'accepted',
      latestScore: 99,
      latestRecommendation: 'strong_yes',
    });
    const strongYes = await seedOpportunity({
      status: 'new',
      latestScore: 90,
      latestRecommendation: 'strong_yes',
    });
    const yes80 = await seedOpportunity({
      status: 'following',
      latestScore: 80,
      latestRecommendation: 'yes',
    });
    const no10 = await seedOpportunity({
      status: 'new',
      latestScore: 10,
      latestRecommendation: 'no',
    });
    const maybe50 = await seedOpportunity({
      status: 'watching',
      latestScore: 50,
      latestRecommendation: 'maybe',
    });
    await seedOpportunity({ status: 'new' });
    const yes70 = await seedOpportunity({
      status: 'new',
      latestRecommendation: 'yes',
      latestScore: 70,
    });
    const yes75 = await seedOpportunity({
      status: 'new',
      latestRecommendation: 'yes',
      latestScore: 75,
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/opportunities/top',
      headers: { authorization: `Bearer ${TOKEN}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    const items: Array<{ id: string }> = body.data;
    expect(items).toHaveLength(5);
    // yes 一档 3 条按分数倒序，之后 maybe；no 与未分析被 limit 截掉
    expect(items.map((i) => i.id)).toEqual([strongYes, yes80, yes75, yes70, maybe50]);
    expect(items.map((i) => i.id)).not.toContain(accepted);
    expect(items.map((i) => i.id)).not.toContain(no10);
    await app.close();
  });

  it('top：?limit 限制返回条数', async () => {
    const app = await buildApp(deps);
    for (let i = 0; i < 3; i += 1) {
      await seedOpportunity();
    }

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/opportunities/top?limit=2',
      headers: { authorization: `Bearer ${TOKEN}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toHaveLength(2);
    await app.close();
  });

  it('top：limit 非法返回 400', async () => {
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/opportunities/top?limit=0',
      headers: { authorization: `Bearer ${TOKEN}` },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
    await app.close();
  });

  it('摘要视图：返回摘要字段且不含完整描述', async () => {
    const app = await buildApp(deps);
    const id = await seedOpportunity({
      status: 'new',
      latestScore: 88,
      latestRecommendation: 'strong_yes',
    });
    const analysis = await db.analysis.create({
      data: {
        opportunityId: id,
        type: 'project',
        status: 'succeeded',
        userPrompt: 'p',
        modelId: 'fake-model',
        skillVersion: 'project-scout@1.0.0',
        promptHash: 'x'.repeat(12),
        result: {
          summary: '物流系统开发',
          risks: [{ type: 'scope', severity: 'high', description: 'r1' }],
          customerQuestions: ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'],
        } as object,
      },
    });
    const score = await db.score.create({
      data: {
        analysisId: analysis.id,
        totalScore: 88,
        confidence: 0.9,
        recommendation: 'strong_yes',
        breakdown: {},
        economics: {
          currency: 'CNY',
          humanHours: 40,
          externalCostCents: 0,
          feeRate: 0.1,
          revenueBasisCents: null,
          revenueBasisSource: null,
          netIncomeCents: null,
          hourlyNetCents: null,
          price: { floorCents: 100000, recommendedCents: 200000, highCents: 300000 },
          assumptions: [],
          flags: [],
        } as object,
        inputSnapshot: {},
        scoringVersion: 'scoring@1',
      },
    });
    await db.opportunity.update({
      where: { id },
      data: { latestScoreId: score.id, latestHourlyCents: 50000 },
    });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/opportunities/${id}`,
      headers: { authorization: `Bearer ${TOKEN}` },
    });

    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data).toMatchObject({
      id,
      status: 'new',
      score: 88,
      recommendation: 'strong_yes',
      summary: '物流系统开发',
      hourlyCents: 50000,
      recommendedPriceCents: 200000,
    });
    expect(data.topRisks).toHaveLength(1);
    expect(data.customerQuestions).toHaveLength(5);
    expect(JSON.stringify(data)).not.toContain('这是第');
    expect(data.description).toBeUndefined();
    expect(data.detailText).toBeUndefined();
    await app.close();
  });

  it('摘要视图：商机不存在返回 404', async () => {
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/opportunities/00000000-0000-4000-8000-0000000000ff',
      headers: { authorization: `Bearer ${TOKEN}` },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('NOT_FOUND');
    await app.close();
  });

  it('status：to=following 成功且 decision 记录 actor=integration', async () => {
    const app = await buildApp(deps);
    const id = await seedOpportunity({ status: 'new' });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/opportunities/${id}/status`,
      headers: { ...CSRF, authorization: `Bearer ${TOKEN}` },
      payload: { to: 'following', reason: 'high_score' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().data.status).toBe('following');
    const decision = await db.decision.findFirstOrThrow({ where: { opportunityId: id } });
    expect(decision.actor).toBe('integration');
    expect(decision.reason).toBe('high_score');
    await app.close();
  });

  it('status：to 不在 following/watching/rejected 时返回 400', async () => {
    const app = await buildApp(deps);
    const id = await seedOpportunity({ status: 'new' });

    for (const to of ['accepted', 'new', 'expired']) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/integrations/opportunities/${id}/status`,
        headers: { ...CSRF, authorization: `Bearer ${TOKEN}` },
        payload: { to },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    }
    await app.close();
  });

  it('status：reason 不属于目标状态的可选原因返回 400', async () => {
    const app = await buildApp(deps);
    const id = await seedOpportunity({ status: 'new' });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/opportunities/${id}/status`,
      headers: { ...CSRF, authorization: `Bearer ${TOKEN}` },
      payload: { to: 'rejected', reason: 'high_score' },
    });

    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it('status：非法状态转换返回 409', async () => {
    const app = await buildApp(deps);
    const id = await seedOpportunity({ status: 'completed' });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/opportunities/${id}/status`,
      headers: { ...CSRF, authorization: `Bearer ${TOKEN}` },
      payload: { to: 'watching' },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('INVALID_TRANSITION');
    await app.close();
  });

  it('status：商机不存在返回 404', async () => {
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/opportunities/00000000-0000-4000-8000-0000000000ff/status',
      headers: { ...CSRF, authorization: `Bearer ${TOKEN}` },
      payload: { to: 'rejected' },
    });

    expect(res.statusCode).toBe(404);
    await app.close();
  });
});
