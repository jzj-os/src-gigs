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

// 07-api.md §3.1/§6：GET /opportunities 列表（筛选、排序、分页）
describe('GET /api/v1/opportunities（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;
  let sourceAId: string;
  let sourceBId: string;

  const list = async (query = '') => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/opportunities${query}`,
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

    // 清空并种入固定数据集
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

    sourceAId = await createSource(db, { code: 'source_a' });
    sourceBId = await createSource(db, { code: 'source_b' });

    const day = (n: number) => new Date(Date.UTC(2026, 10, 10 + n, 4, 0, 0));

    // 正常商机，含评分
    const strong = await seedOpportunity(db, sourceAId, {
      title: '企业级 CRM 定制开发',
      description: '需要开发一套客户管理系统',
      category: 'development',
      latestScore: 88,
      latestRecommendation: 'strong_yes',
      latestHourlyCents: 25000,
      publishedAt: day(1),
    });
    await db.score.create({
      data: {
        analysisId: (
          await db.analysis.create({
            data: {
              opportunityId: strong.id,
              type: 'project',
              userPrompt: 'p',
              modelId: 'fake',
              skillVersion: 'project-scout@1.0.0',
              promptHash: 'h',
            },
          })
        ).id,
        totalScore: 88,
        confidence: 0.8,
        recommendation: 'strong_yes',
        breakdown: {},
        economics: {},
        inputSnapshot: {},
        scoringVersion: 'v1',
      },
    });
    await db.opportunity.update({
      where: { id: strong.id },
      data: { latestScoreId: strong.id },
    });

    await seedOpportunity(db, sourceAId, {
      title: 'Excel 报表自动化脚本',
      description: '把手工报表流程自动化',
      category: 'automation',
      latestScore: 70,
      latestRecommendation: 'yes',
      latestHourlyCents: 30000,
      publishedAt: day(2),
    });

    await seedOpportunity(db, sourceBId, {
      title: '公司官网建设',
      description: '做一个展示型官网',
      category: 'development',
      latestScore: 55,
      latestRecommendation: 'maybe',
      publishedAt: day(3),
    });

    // 未分析
    await seedOpportunity(db, sourceBId, {
      title: '数据录入兼职',
      description: '批量录入数据',
      category: 'unknown',
      publishedAt: day(4),
    });

    // 排最后
    await seedOpportunity(db, sourceAId, {
      title: '刷单任务',
      description: '不需要技术',
      category: 'other',
      latestScore: 90,
      latestRecommendation: 'no',
      publishedAt: day(0),
    });

    // 被预筛排除
    await seedOpportunity(db, sourceAId, {
      title: '驻场开发三个月',
      description: '需要驻场',
      prefilterReason: 'excluded_keyword',
    });

    // 重复
    await seedOpportunity(db, sourceBId, {
      title: '官网建设重复发布',
      description: '与另一条相同',
      duplicateOfId: (await db.opportunity.findFirstOrThrow({ where: { title: '公司官网建设' } }))
        .id,
    });

    // 已拒绝（默认 status 不可见）
    await seedOpportunity(db, sourceAId, {
      title: '已拒绝的低价单',
      description: '预算太低',
      status: 'rejected',
    });

    // 需复核
    await seedOpportunity(db, sourceAId, {
      title: '分类置信度低的单',
      description: '信息不足',
      analysisStatus: 'needs_review',
    });

    // 即将截止
    await seedOpportunity(db, sourceBId, {
      title: '明天截止的急单',
      description: '尽快交付',
      deadlineAt: new Date(Date.UTC(2026, 11, 1, 4, 0, 0)),
    });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('未登录返回 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/opportunities' });
    expect(res.statusCode).toBe(401);
  });

  it('返回信封 success/data/meta（total/page/pageSize）与列表项字段', async () => {
    const { status, body } = await list('?pageSize=2&page=2');
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(2);
    expect(body.meta).toEqual({ total: 7, page: 2, pageSize: 2 });
    const item = body.data[0];
    for (const key of [
      'id',
      'title',
      'sourceCode',
      'sourceUrl',
      'category',
      'status',
      'analysisStatus',
      'budgetMinCents',
      'budgetMaxCents',
      'budgetText',
      'publishedAt',
      'deadlineAt',
      'latestScore',
      'latestRecommendation',
      'latestHourlyCents',
      'prefilterReason',
      'contentChanged',
      'createdAt',
    ]) {
      expect(item).toHaveProperty(key);
    }
  });

  it('默认隐藏预筛排除与重复，且默认 status 为 new/following/watching', async () => {
    const { body } = await list();
    const titles = body.data.map((o: { title: string }) => o.title);
    expect(titles).not.toContain('驻场开发三个月');
    expect(titles).not.toContain('官网建设重复发布');
    expect(titles).not.toContain('已拒绝的低价单');
    expect(body.meta.total).toBe(7);
  });

  it('includeExcluded=true 时显示预筛排除与重复商机', async () => {
    const { body } = await list('?includeExcluded=true');
    const titles = body.data.map((o: { title: string }) => o.title);
    expect(titles).toContain('驻场开发三个月');
    expect(titles).toContain('官网建设重复发布');
    expect(body.meta.total).toBe(9);
  });

  it('priority 排序：strong_yes > yes > maybe > 未分析 > no，同分按 latestScore、publishedAt', async () => {
    const { body } = await list();
    expect(
      body.data.map((o: { latestRecommendation: string | null }) => o.latestRecommendation),
    ).toEqual(['strong_yes', 'yes', 'maybe', null, null, null, 'no']);
  });

  it('q 按标题或描述 ILIKE 过滤', async () => {
    const byTitle = await list('?q=CRM');
    expect(byTitle.body.meta.total).toBe(1);
    expect(byTitle.body.data[0].title).toBe('企业级 CRM 定制开发');

    const byDesc = await list('?q=%E6%89%B9%E9%87%8F');
    expect(byDesc.body.data.map((o: { title: string }) => o.title)).toEqual(['数据录入兼职']);
  });

  it('source 过滤', async () => {
    const { body } = await list('?source=source_b&includeExcluded=true');
    expect(body.meta.total).toBe(4);
    expect(new Set(body.data.map((o: { sourceCode: string }) => o.sourceCode))).toEqual(
      new Set(['source_b']),
    );
  });

  it('category 过滤', async () => {
    const { body } = await list('?category=automation');
    expect(body.meta.total).toBe(1);
    expect(body.data[0].title).toBe('Excel 报表自动化脚本');
  });

  it('status 显式数组（重复同名参数）过滤', async () => {
    const { body } = await list('?status=rejected&status=watching');
    expect(body.meta.total).toBe(1);
    expect(body.data[0].title).toBe('已拒绝的低价单');
  });

  it('recommendation 多选过滤（重复同名参数）', async () => {
    const { body } = await list('?recommendation=strong_yes&recommendation=yes');
    const recs = body.data.map(
      (o: { latestRecommendation: string | null }) => o.latestRecommendation,
    );
    expect([...recs].sort()).toEqual(['strong_yes', 'yes']);
  });

  it('analysisStatus 过滤', async () => {
    const { body } = await list('?analysisStatus=needs_review');
    expect(body.meta.total).toBe(1);
    expect(body.data[0].title).toBe('分类置信度低的单');
  });

  it('scoreMin 过滤', async () => {
    const { body } = await list('?scoreMin=70');
    const scores = body.data.map((o: { latestScore: number | null }) => o.latestScore);
    expect(scores).toEqual([88, 70, 90]);
  });

  it('sort=score 按 latestScore 倒序', async () => {
    const { body } = await list('?sort=score');
    expect(body.data.map((o: { latestScore: number | null }) => o.latestScore)).toEqual([
      90,
      88,
      70,
      55,
      null,
      null,
      null,
    ]);
  });

  it('sort=published 按 publishedAt 倒序', async () => {
    const { body } = await list('?sort=published');
    const dates = body.data.map((o: { publishedAt: string | null }) => o.publishedAt);
    const sorted = [...dates].sort((a: string | null, b: string | null) =>
      (b ?? '').localeCompare(a ?? ''),
    );
    expect(dates).toEqual(sorted);
  });

  it('sort=deadline 按 deadlineAt 升序且 NULL 在最后', async () => {
    const { body } = await list('?sort=deadline');
    expect(body.data[0].title).toBe('明天截止的急单');
    expect(body.data[body.data.length - 1].deadlineAt).toBeNull();
  });

  it('page/pageSize 分页且不越界', async () => {
    const { body } = await list('?page=4&pageSize=2');
    expect(body.meta).toEqual({ total: 7, page: 4, pageSize: 2 });
    expect(body.data).toHaveLength(1);
  });

  it('pageSize 超过 100 返回 400 VALIDATION_ERROR', async () => {
    const { status, body } = await list('?pageSize=101');
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('page 小于 1 返回 400 VALIDATION_ERROR', async () => {
    const { status, body } = await list('?page=0');
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });
});
