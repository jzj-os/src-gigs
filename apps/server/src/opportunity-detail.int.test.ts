import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import { createManualOpportunity, changeStatus, upsertExecution, type DomainCtx } from '@os/core';
import { createDb, seedSettings, seedSource, TEST_DATABASE_URL, type Db } from '@os/core/testing';

import { buildApp } from './app';
import { makeTestConfig, sessionCookie } from './int-helpers';

// 07-api.md §3.1：GET /opportunities/:id 详情
describe('GET /api/v1/opportunities/:id（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;
  let ctx: DomainCtx;
  let oppId: string;
  let dupId: string;
  let acceptTime: Date;

  const get = async (id: string) => {
    const res = await app.inject({ method: 'GET', url: `/api/v1/opportunities/${id}`, cookies });
    return { status: res.statusCode, body: res.json() };
  };

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config, boss: null });
    cookies = sessionCookie(config);
    ctx = { db, boss: null, actor: 'user', now: () => new Date() };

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
    await seedSource(db, 'source_b');

    // 主商机：手动录入 → 分析记录 ×2 → 评分 → 接单 → 执行记录
    const opp = await createManualOpportunity(ctx, {
      externalId: null,
      sourceUrl: 'https://example.com/o/1',
      title: '电商后台系统开发',
      description: '完整电商后台',
      detailText: '正文内容',
      budgetMinCents: 500000,
      budgetMaxCents: 1000000,
      budgetText: '5000-10000 元',
      durationDays: 30,
      publishedAt: null,
      deadlineAt: new Date('2026-12-31T00:00:00.000Z'),
      tags: ['电商'],
      sourceClosed: false,
    });
    oppId = opp.id;

    const mkAnalysis = async (createdAt: Date, suffix: string) =>
      db.analysis.create({
        data: {
          opportunityId: oppId,
          type: 'project',
          status: 'succeeded',
          result: { summary: `摘要${suffix}`, totalScore: 88 },
          userPrompt: `机密提示词${suffix}`,
          modelId: 'fake-model',
          skillVersion: 'project-scout@1.0.0',
          promptHash: 'hash123',
          costUsd: 0.01,
          durationMs: 1200,
          createdAt,
        },
      });
    const older = await mkAnalysis(new Date(Date.now() - 60_000), '旧');
    await mkAnalysis(new Date(), '新');

    const score = await db.score.create({
      data: {
        analysisId: older.id,
        totalScore: 88,
        confidence: 0.8,
        recommendation: 'strong_yes',
        breakdown: {},
        economics: {
          currency: 'CNY',
          humanHours: 10,
          externalCostCents: 0,
          feeRate: 0.1,
          revenueBasisCents: 1000000,
          revenueBasisSource: 'budget',
          netIncomeCents: 900000,
          hourlyNetCents: 90000,
          assumptions: [],
          flags: [],
        },
        inputSnapshot: {},
        scoringVersion: 'v1',
      },
    });
    await db.opportunity.update({
      where: { id: oppId },
      data: {
        latestScoreId: score.id,
        latestScore: 88,
        latestRecommendation: 'strong_yes',
        latestHourlyCents: 90000,
        analyzedContentHash: 'different-from-content-hash',
      },
    });

    // 接单（写 decision，accept 时间晚于评分）→ 执行记录
    acceptTime = new Date();
    await changeStatus({ ...ctx, now: () => acceptTime }, oppId, 'accepted');
    await upsertExecution({ ...ctx, now: () => new Date(acceptTime.getTime() + 1000) }, oppId, {
      contractCents: 1000000,
      platformFeeCents: 100000,
      toolCostCents: 10000,
      otherCostCents: 0,
      actualHours: 5,
    });

    // 重复商机（指向主商机）
    const dup = await db.opportunity.create({
      data: {
        sourceId: (await db.source.findFirstOrThrow({ where: { code: 'source_b' } })).id,
        sourceExternalId: 'dup-1',
        fingerprint: 'dup-fp',
        contentHash: 'dup-hash',
        title: '电商后台系统（重复发布）',
        description: '同一条需求',
        duplicateOfId: oppId,
      },
    });
    dupId = dup.id;
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('不存在的 id 返回 404', async () => {
    const { status, body } = await get('00000000-0000-7000-8000-000000000000');
    expect(status).toBe(404);
    expect(body.success).toBe(false);
  });

  it('返回 opportunity 全字段（含 detailText、userEditedFields）与 contentChanged', async () => {
    const { status, body } = await get(oppId);
    expect(status).toBe(200);
    const o = body.data.opportunity;
    expect(o.title).toBe('电商后台系统开发');
    expect(o.detailText).toBe('正文内容');
    expect(o.userEditedFields).toEqual([]);
    expect(o.budgetMinCents).toBe(500000);
    expect(o.deadlineAt).toBe('2026-12-31T00:00:00.000Z');
    expect(o.sourceCode).toBe('manual');
    expect(o.contentChanged).toBe(true); // analyzedContentHash != contentHash
  });

  it('latestAnalysis 返回 latestScoreId 对应的 Score 与 Analysis', async () => {
    const { body } = await get(oppId);
    expect(body.data.latestAnalysis).not.toBeNull();
    expect(body.data.latestAnalysis.score.totalScore).toBe(88);
    expect(body.data.latestAnalysis.score.recommendation).toBe('strong_yes');
    expect(body.data.latestAnalysis.analysis.id).toBeTruthy();
  });

  it('analyses 时间倒序，且不含 result 与 userPrompt', async () => {
    const { body } = await get(oppId);
    const analyses = body.data.analyses;
    expect(analyses).toHaveLength(2);
    expect(analyses[0].createdAt >= analyses[1].createdAt).toBe(true);
    for (const a of analyses) {
      expect(a).not.toHaveProperty('result');
      expect(a).not.toHaveProperty('userPrompt');
      expect(JSON.stringify(a)).not.toContain('机密提示词');
    }
  });

  it('decisions 记录接单决策（from/to/actor）', async () => {
    const { body } = await get(oppId);
    expect(body.data.decisions).toHaveLength(1);
    expect(body.data.decisions[0]).toMatchObject({
      fromStatus: 'new',
      toStatus: 'accepted',
      actor: 'user',
    });
  });

  it('execution 附带 actualNetCents、actualHourlyCents、hoursDeviation（04 §8）', async () => {
    const { body } = await get(oppId);
    const e = body.data.execution;
    expect(e.contractCents).toBe(1000000);
    expect(e.actualNetCents).toBe(890000);
    expect(e.actualHourlyCents).toBe(178000);
    expect(e.hoursDeviation).toBeCloseTo(-0.5); // 接单前最近 Score 的 humanHours=10
    expect(e.estimatedHumanHours).toBeUndefined(); // 内部字段不外泄
  });

  it('未接单的商机 execution 为 null', async () => {
    const opp = await createManualOpportunity(ctx, {
      externalId: null,
      sourceUrl: null,
      title: '普通未接单商机',
      description: '还没分析也没接单',
      detailText: null,
      budgetMinCents: null,
      budgetMaxCents: null,
      budgetText: null,
      durationDays: null,
      publishedAt: null,
      deadlineAt: null,
      tags: [],
      sourceClosed: false,
    });
    const { body } = await get(opp.id);
    expect(body.data.execution).toBeNull();
    expect(body.data.latestAnalysis).toBeNull();
    expect(body.data.duplicateOf).toBeNull();
  });

  it('duplicateOf 返回被重复商机的 id、title、sourceCode', async () => {
    const { body } = await get(dupId);
    expect(body.data.duplicateOf).toMatchObject({
      id: oppId,
      title: '电商后台系统开发',
      sourceCode: 'manual',
    });
  });
});
