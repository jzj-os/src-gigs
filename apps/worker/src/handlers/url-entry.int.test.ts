import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createLogger, createScoutAgent } from '@os/core';
import {
  createBrowserManager,
  registerAdapter,
  startTestSite,
  type BrowserManager,
  type TestSite,
} from '@os/collectors';
import {
  createDomainHarness,
  createFakeLlm,
  seedSource,
  type DomainHarness,
} from '@os/core/testing';
import { SourceConfigSchema } from '@os/shared';

import { createAnalysisHandler } from './analysis';
import { createCollectionHandler } from './collection';

// 09-tasks.md T-14 验收：模拟站点 URL 录入 → 采集详情 → 入库 → 分析全链路（FakeLlm）。
// server 侧的 202/422 路由行为在 apps/server 的 opportunity-url.int.test.ts 覆盖，
// 这里从入队 payload 开始驱动同一条链路。


const HIGH_CLASSIFICATION = JSON.stringify({
  category: 'development',
  confidence: 0.9,
  reason: '交付物是系统开发，属于开发项目',
});

const dim = (level: number, confidence: number, evidence: string) => ({
  level,
  confidence,
  evidence: [evidence],
});

const HIGH_PROJECT = JSON.stringify({
  summary: '客户需要开发一套客户管理系统。',
  businessGoal: '沉淀客户数据',
  functionalScope: ['客户录入', '跟进记录', '报表导出'],
  deliverables: ['Web 后台', '源码'],
  implicitRequirements: ['部署与运维'],
  technicalPlan: { stack: ['Node.js'], modules: ['客户模块'], approach: '先做 MVP。' },
  commercialValue: dim(5, 0.8, '预算 5000-10000 元'),
  techMatch: dim(5, 0.8, 'Node.js 为擅长'),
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

describe('链接录入全链路（集成）', () => {
  let harness: DomainHarness;
  let site: TestSite;
  let profileDir: string;
  let manager: BrowserManager;
  let fakeLlm: ReturnType<typeof createFakeLlm>;
  const scripts: Parameters<typeof createFakeLlm>[0] = {};
  let runCollection: (url: string) => Promise<void>;
  let runAnalysis: (opportunityId: string) => Promise<void>;

  beforeAll(async () => {
    harness = await createDomainHarness();
    site = await startTestSite();
    registerAdapter(site.adapter);
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-url-entry-'));
    manager = createBrowserManager({
      profileDir,
      random: () => 0,
      sleep: async () => undefined,
    });
    fakeLlm = createFakeLlm(scripts);
    const log = createLogger('url-entry-test', { level: 'silent' });
    const collect = createCollectionHandler({
      db: harness.db,
      boss: null,
      log,
      browserManager: manager,
    });
    runCollection = async (url) => {
      await collect({ sourceCode: 'test_site', trigger: 'url', url });
    };
    const analysis = createAnalysisHandler({
      db: harness.db,
      log,
      agent: createScoutAgent({ llm: fakeLlm, maxOutputTokens: 8_000 }),
      modelId: 'fake-model',
      dailyBudgetUsd: 5,
    });
    runAnalysis = async (opportunityId) => {
      await analysis({ opportunityId }, { retryCount: 0, retryLimit: 3 });
    };
  });

  beforeEach(async () => {
    await harness.reset();
    await seedSource(harness.db, 'test_site');
    await harness.db.source.update({
      where: { code: 'test_site' },
      data: {
        enabled: true,
        sessionStatus: 'logged_in',
        config: SourceConfigSchema.parse({ listUrls: [`${site.url}/list`], minIntervalMs: 3000 }),
      },
    });
    site.state.sessionOk = true;
    fakeLlm.calls.length = 0;
  });

  afterEach(async () => {
    await harness.close();
  });

  it('URL 录入 → 采集详情 → 入库 → 分析全链路', { timeout: 120_000 }, async () => {
    const url = `${site.url}/items/9001`;

    scripts.classify = [HIGH_CLASSIFICATION];
    scripts['project-scout'] = [HIGH_PROJECT];
    // server 入队 collection { trigger: 'url' }（07 §3.1 / 06 §8）后从 worker 侧驱动链路
    await runCollection(url);

    const opportunity = await harness.db.opportunity.findFirstOrThrow({
      where: { sourceExternalId: '9001' },
    });
    expect(opportunity.title).toBe('客户管理系统开发');
    expect(opportunity.analysisStatus).toBe('queued');

    await runAnalysis(opportunity.id);

    const analyzed = await harness.db.opportunity.findUniqueOrThrow({
      where: { id: opportunity.id },
    });
    expect(analyzed.analysisStatus).toBe('done');
    expect(analyzed.latestScoreId).not.toBeNull();
    const events = (await harness.db.outboxEvent.findMany()).map((e) => e.eventType);
    expect(events).toContain('opportunity.created');
    expect(events).toContain('opportunity.analyzed');
    const task = await harness.db.collectionTask.findFirstOrThrow();
    expect(task.trigger).toBe('url');
  });

  it('URL 指向不可用页面 → 任务 failed 且不调用 LLM', { timeout: 120_000 }, async () => {
    await expect(runCollection(`${site.url}/server-error`)).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'SOURCE_UNAVAILABLE',
    );
    const task = await testTask();
    expect(task.status).toBe('failed');
    expect(fakeLlm.calls).toHaveLength(0);
  });

  async function testTask() {
    return harness.db.collectionTask.findFirstOrThrow({ orderBy: { startedAt: 'desc' } });
  }
});
