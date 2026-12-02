import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createLogger,
  createManualOpportunity,
  createScoutAgent,
  QUEUE_DEFINITIONS,
  type DomainCtx,
} from '@os/core';
import {
  createDomainHarness,
  createFakeLlm,
  seedSource,
  type DomainHarness,
} from '@os/core/testing';

import { createAnalysisHandler, type AnalysisHandlerDeps } from './analysis';
import type { JobInfo } from './job-info';

// FakeLlm 预设输出（JSON 字符串）
const HIGH_CLASSIFICATION = JSON.stringify({
  category: 'development',
  confidence: 0.9,
  reason: '交付物是小程序与后台系统，属于开发项目',
});

const LOW_CLASSIFICATION = JSON.stringify({
  category: 'development',
  confidence: 0.3,
  reason: '不太确定',
});

const OTHER_CLASSIFICATION = JSON.stringify({
  category: 'other',
  confidence: 0.95,
  reason: '线下活动策划，不是软件需求',
});

const dim = (level: number, confidence: number, evidence: string) => ({
  level,
  confidence,
  evidence: [evidence],
});

const HIGH_PROJECT = JSON.stringify({
  summary: '客户需要开发一套客户管理系统，包含客户录入、跟进与报表导出。',
  businessGoal: '沉淀客户数据，提高跟进效率。',
  functionalScope: ['客户录入', '跟进记录', '报表导出'],
  deliverables: ['Web 后台', '源码'],
  implicitRequirements: ['部署与运维'],
  technicalPlan: {
    stack: ['Node.js', 'PostgreSQL'],
    modules: ['客户模块'],
    approach: '先做 MVP。',
  },
  commercialValue: dim(5, 0.8, '预算 5000-10000 元，区间明确'),
  techMatch: dim(5, 0.8, 'Node.js 与 PostgreSQL 均为擅长'),
  requirementClarity: dim(5, 0.8, '功能列表明确'),
  deliveryRisk: dim(5, 0.8, '无高风险信号'),
  aiCoverage: 0.7,
  aiCoverageNote: 'CRUD 适合 AI 生成',
  estimatedEffort: {
    developmentHours: 50,
    testingHours: 10,
    deploymentHours: 4,
    communicationHours: 6,
    confidence: 0.7,
  },
  externalCostsCny: 300,
  risks: [],
  complianceFlags: [],
  missingInformation: [],
  customerQuestions: [],
  assumptions: [],
  followUpAdvice: '建议跟进',
});

const HIGH_AUTOMATION = JSON.stringify({
  summary: '每日把订单表格整理成汇总报表并发邮件。',
  workflow: [{ step: '导出订单', automatable: 'partial', method: 'rpa' }],
  inputRequirements: ['后台账号'],
  outputRequirements: ['日报表'],
  acceptanceCriteria: ['数据一致'],
  toolchain: ['Python'],
  humanCheckpoints: ['发送前抽查'],
  feasibility: dim(5, 0.8, '流程固定'),
  repeatability: dim(5, 0.8, '每日执行'),
  humanIntervention: dim(5, 0.8, '人工只需抽查'),
  complianceRisk: dim(5, 0.8, '无违规采集'),
  productizationPotential: dim(3, 0.5, '可复用'),
  automationCoverage: 0.8,
  effort: { setupHours: 8, runs: 60, humanHoursPerRun: 0.1, aiCostPerRunCny: 0.5, confidence: 0.7 },
  externalCostsCny: 50,
  risks: [],
  complianceFlags: [],
  missingInformation: [],
  customerQuestions: [],
  assumptions: [],
  followUpAdvice: '建议跟进',
});

const INVALID_JSON = '{"answer": "not a number"}';

function finalJob(): JobInfo {
  return { retryCount: 0, retryLimit: QUEUE_DEFINITIONS.analysis.queueOptions.retryLimit };
}

describe('analysis handler（集成）', () => {
  let harness: DomainHarness;
  let deps: AnalysisHandlerDeps;
  let scripts: Parameters<typeof createFakeLlm>[0];
  let fakeLlm: ReturnType<typeof createFakeLlm>;
  let handle: ReturnType<typeof createAnalysisHandler>;

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    scripts = {};
    fakeLlm = createFakeLlm(scripts);
    deps = {
      db: harness.db,
      log: createLogger('analysis-test', { level: 'silent' }),
      agent: createScoutAgent({ llm: fakeLlm, maxOutputTokens: 8000 }),
      modelId: 'fake-model',
      dailyBudgetUsd: 5,
    };
    handle = createAnalysisHandler(deps);
  });

  afterEach(async () => {
    await harness.close();
  });

  // 录入（走 createManualOpportunity，boss=null 不入队）→ 手动置 queued
  async function seedQueuedOpportunity(
    overrides: Partial<{ title: string; description: string }> = {},
  ): Promise<string> {
    await seedSource(harness.db, 'manual');
    const ctx: DomainCtx = { db: harness.db, boss: null, actor: 'user', now: () => new Date() };
    const opportunity = await createManualOpportunity(
      ctx,
      {
        externalId: null,
        sourceUrl: null,
        title: overrides.title ?? '开发客户管理系统小程序和后台',
        description:
          overrides.description ??
          '需要开发一套客户管理系统，包含客户录入、跟进记录和报表导出功能，预算 5000-10000 元。',
        detailText: null,
        budgetMinCents: 500000,
        budgetMaxCents: 1000000,
        budgetText: '5000-10000 元',
        durationDays: 30,
        publishedAt: null,
        deadlineAt: null,
        tags: [],
        sourceClosed: false,
      },
      { analyze: true },
    );
    return opportunity.id;
  }

  it(
    '录入 → 分析全链路：analyses、scores、冗余列、analyzed 与 qualified 事件',
    { timeout: 20_000 },
    async () => {
      scripts.classify = [HIGH_CLASSIFICATION];
      scripts['project-scout'] = [HIGH_PROJECT];
      const id = await seedQueuedOpportunity();

      await handle({ opportunityId: id }, finalJob());

      const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
      expect(opportunity.analysisStatus).toBe('done');
      expect(opportunity.category).toBe('development');
      expect(opportunity.latestScore).toBeGreaterThanOrEqual(75);
      expect(opportunity.latestRecommendation).toBe('strong_yes');
      expect(opportunity.latestHourlyCents).not.toBeNull();
      // development 分析的 aiCoverage 落库为 0-100 整数百分比
      expect(opportunity.latestAiCoverage).not.toBeNull();
      expect(opportunity.latestAiCoverage).toBeGreaterThanOrEqual(0);
      expect(opportunity.latestAiCoverage).toBeLessThanOrEqual(100);
      expect(opportunity.latestScoreId).not.toBeNull();
      expect(opportunity.analyzedContentHash).toBe(opportunity.contentHash);
      expect(opportunity.analysisError).toBeNull();

      const analyses = await harness.db.analysis.findMany({ orderBy: { createdAt: 'asc' } });
      expect(analyses).toHaveLength(2);
      const [classification, project] = analyses as [
        (typeof analyses)[number],
        (typeof analyses)[number],
      ];
      expect(classification?.type).toBe('classification');
      expect(classification?.status).toBe('succeeded');
      expect(classification?.skillVersion).toBe('classify@1.0.0');
      expect(classification?.promptHash).toMatch(/^[0-9a-f]{12}$/);
      expect(classification?.attempts).toBe(1);
      expect(classification?.costUsd).toBeCloseTo(0.01);
      const projectMeta = project ?? null;
      expect(projectMeta?.type).toBe('project');
      expect(projectMeta?.status).toBe('succeeded');
      expect(projectMeta?.skillVersion).toBe('project-scout@1.0.0');
      expect(projectMeta?.userPrompt).toContain('客户管理系统');
      const score = await harness.db.score.findFirstOrThrow({
        where: { analysisId: projectMeta?.id ?? '' },
      });
      expect(score.totalScore).toBe(opportunity.latestScore);
      expect(score.scoringVersion).toBe('scoring@1');

      const events = await harness.db.outboxEvent.findMany({ orderBy: { occurredAt: 'asc' } });
      const types = events.map((e) => e.eventType);
      expect(types).toContain('opportunity.created');
      expect(types).toContain('opportunity.analyzed');
      expect(types).toContain('opportunity.qualified');
      const qualified = events.find((e) => e.eventType === 'opportunity.qualified');
      expect(qualified?.entityId).toBe(id);
      expect(qualified?.payload).toMatchObject({
        data: { opportunityId: id, category: 'development' },
      });
    },
  );

  it('商机不存在时幂等结束，不抛错', async () => {
    await expect(
      handle({ opportunityId: '00000000-0000-4000-8000-000000000001' }, finalJob()),
    ).resolves.toBeUndefined();
  });

  it('analysisStatus 不是 queued/running 时幂等结束，不调用 LLM', async () => {
    const id = await seedQueuedOpportunity();
    await harness.db.opportunity.update({
      where: { id },
      data: { analysisStatus: 'done' },
    });

    await handle({ opportunityId: id }, finalJob());

    expect(fakeLlm.calls).toHaveLength(0);
  });

  // ---------- 分类分支 ----------

  it('分类置信度低于偏好阈值 → needs_review，不调用详情分析', async () => {
    scripts.classify = [LOW_CLASSIFICATION];
    const id = await seedQueuedOpportunity();

    await handle({ opportunityId: id }, finalJob());

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.analysisStatus).toBe('needs_review');
    // 默认阈值 0.6，低置信度路径未定义错误码
    expect(opportunity.analysisError).toBeNull();
    // 只调用了一次 LLM（classify），没有详情分析
    expect(fakeLlm.calls).toHaveLength(1);
  });

  it('LLM 分类为 other → done + latestRecommendation=no，不写 analyzed 事件', async () => {
    scripts.classify = [OTHER_CLASSIFICATION];
    const id = await seedQueuedOpportunity();

    await handle({ opportunityId: id }, finalJob());

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.analysisStatus).toBe('done');
    expect(opportunity.category).toBe('other');
    expect(opportunity.latestRecommendation).toBe('no');
    // 结论导向（用户需求 2026-12-01）：非软件需求自动淘汰，强理由可见
    expect(opportunity.status).toBe('rejected');
    expect(opportunity.prefilterReason).toContain('线下活动策划，不是软件需求');
    const decision = await harness.db.decision.findFirstOrThrow({
      where: { opportunityId: id, toStatus: 'rejected' },
      orderBy: { createdAt: 'desc' },
    });
    expect(decision.reason).toContain('不是软件需求');
    const types = (await harness.db.outboxEvent.findMany()).map((e) => e.eventType);
    expect(types).not.toContain('opportunity.analyzed');
    expect(types).not.toContain('opportunity.qualified');
  });

  it('预筛规则分类命中时跳过 LLM 分类（标题含两个开发关键词）', async () => {
    scripts['project-scout'] = [HIGH_PROJECT];
    const id = await seedQueuedOpportunity({
      title: '开发小程序系统，包含 API 接口',
      description: '需要开发一套客户管理小程序与后台系统，管理客户跟进与合同。',
    });

    await handle({ opportunityId: id }, finalJob());

    expect(fakeLlm.calls).toHaveLength(1);
    expect(fakeLlm.calls[0]?.system).toContain('# Project Scout');
    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.category).toBe('development');
    expect(opportunity.analysisStatus).toBe('done');
  });

  it('forceCategory 跳过分类、走自动化分析并置 categoryByUser=true', async () => {
    scripts['automation-scout'] = [HIGH_AUTOMATION];
    const id = await seedQueuedOpportunity();

    await handle({ opportunityId: id, forceCategory: 'automation' }, finalJob());

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.category).toBe('automation');
    expect(opportunity.categoryByUser).toBe(true);
    expect(fakeLlm.calls).toHaveLength(1);
    expect(fakeLlm.calls[0]?.system).toContain('# Automation Scout');
    expect(opportunity.analysisStatus).toBe('done');
  });

  // ---------- 输出校验失败与重试 ----------

  it('详情分析 schema 三次失败 → needs_review，错误码与 rawOutput 落库', async () => {
    scripts.classify = [HIGH_CLASSIFICATION];
    scripts['project-scout'] = [INVALID_JSON, INVALID_JSON, INVALID_JSON];
    const id = await seedQueuedOpportunity();

    await handle({ opportunityId: id }, finalJob());

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.analysisStatus).toBe('needs_review');
    expect(opportunity.analysisError).toBe('SCHEMA_INVALID');
    const analysis = await harness.db.analysis.findFirstOrThrow({
      where: { type: 'project' },
    });
    expect(analysis.status).toBe('failed');
    expect(analysis.errorCode).toBe('SCHEMA_INVALID');
    expect(analysis.attempts).toBe(3);
    expect(analysis.rawOutput).toContain('not a number');
  });

  it('LLM_UNAVAILABLE 中间重试：保持 running，错误向上抛给 pg-boss', async () => {
    scripts.classify = [HIGH_CLASSIFICATION];
    scripts['project-scout'] = [{ networkError: 'connection refused' }];
    const id = await seedQueuedOpportunity();

    await expect(handle({ opportunityId: id }, { retryCount: 1, retryLimit: 3 })).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'LLM_UNAVAILABLE',
    );

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.analysisStatus).toBe('running');
    const analysis = await harness.db.analysis.findFirstOrThrow({ where: { type: 'project' } });
    expect(analysis.status).toBe('failed');
    expect(analysis.errorCode).toBe('LLM_UNAVAILABLE');
  });

  it('LLM_UNAVAILABLE 重试耗尽（retryCount >= retryLimit）→ failed', async () => {
    scripts.classify = [HIGH_CLASSIFICATION];
    scripts['project-scout'] = [{ networkError: 'connection refused' }];
    const id = await seedQueuedOpportunity();

    await expect(handle({ opportunityId: id }, { retryCount: 3, retryLimit: 3 })).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'LLM_UNAVAILABLE',
    );

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.analysisStatus).toBe('failed');
    expect(opportunity.analysisError).toBe('LLM_UNAVAILABLE');
  });

  it('超预算：不调用 LLM，直接 failed + LLM_BUDGET_EXCEEDED', async () => {
    scripts.classify = [HIGH_CLASSIFICATION];
    const id = await seedQueuedOpportunity();
    // 当日已有一笔成本 5（≥ 预算 5）
    await harness.db.analysis.create({
      data: {
        opportunityId: id,
        type: 'classification',
        status: 'succeeded',
        userPrompt: 'p',
        modelId: 'fake-model',
        skillVersion: 'classify@1.0.0',
        promptHash: 'x'.repeat(12),
        costUsd: 5,
      },
    });

    await expect(handle({ opportunityId: id }, finalJob())).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'LLM_BUDGET_EXCEEDED',
    );

    expect(fakeLlm.calls).toHaveLength(0);
    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.analysisStatus).toBe('failed');
    expect(opportunity.analysisError).toBe('LLM_BUDGET_EXCEEDED');
  });

  // ---------- qualified 最多一次 ----------

  it('qualified 事件每个商机只发一次（重新分析不再发）', async () => {
    scripts.classify = [HIGH_CLASSIFICATION];
    scripts['project-scout'] = [HIGH_PROJECT];
    const id = await seedQueuedOpportunity();

    await handle({ opportunityId: id }, finalJob());
    await harness.db.opportunity.update({
      where: { id },
      data: { analysisStatus: 'queued' },
    });
    await handle({ opportunityId: id }, finalJob());

    const qualified = await harness.db.outboxEvent.findMany({
      where: { eventType: 'opportunity.qualified', entityId: id },
    });
    expect(qualified).toHaveLength(1);
    // 第二次分析仍产生新的 analyzed 事件与 Score
    const analyzed = await harness.db.outboxEvent.findMany({
      where: { eventType: 'opportunity.analyzed', entityId: id },
    });
    expect(analyzed).toHaveLength(2);
    expect(await harness.db.score.count()).toBe(2);
  });

  it('LLM 分类为 automation → 走自动化分析与 scoreAutomation', async () => {
    scripts.classify = [
      JSON.stringify({ category: 'automation', confidence: 0.9, reason: '交付物是数据整理结果' }),
    ];
    scripts['automation-scout'] = [HIGH_AUTOMATION];
    const id = await seedQueuedOpportunity();

    await handle({ opportunityId: id }, finalJob());

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.category).toBe('automation');
    expect(opportunity.analysisStatus).toBe('done');
    expect(opportunity.latestScoreId).not.toBeNull();
    const analysis = await harness.db.analysis.findFirstOrThrow({
      where: { type: 'automation' },
    });
    expect(analysis.status).toBe('succeeded');
    const score = await harness.db.score.findFirstOrThrow({
      where: { analysisId: analysis.id },
    });
    expect(score.recommendation).toBe(opportunity.latestRecommendation);
  });
});
