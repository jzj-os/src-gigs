import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { MaintenancePayload } from '@os/core';
import { createLogger, ingestRlBatch } from '@os/core';
import {
  createDomainHarness,
  makeOpportunityInput,
  makeRlProjectItem,
  makeRlProjectsBatch,
  type DomainHarness,
} from '@os/core/testing';

import { createMaintenanceHandler, type MaintenanceHandlerDeps } from './maintenance';

// 03-domain.md §7：maintenance 任务 —— hourly（自动过期 + expiring）、daily（数据保留）、rescore_all

const DAY_MS = 24 * 60 * 60 * 1000;
const FIXED_NOW = new Date('2026-11-29T04:00:00.000Z');

describe('maintenance handler（集成）', () => {
  let harness: DomainHarness;
  let deps: MaintenanceHandlerDeps;
  let handle: (payload: MaintenancePayload) => Promise<void>;
  let sourceIdCache: string | null = null;

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    sourceIdCache = null;
    deps = {
      db: harness.db,
      log: createLogger('maintenance-test', { level: 'silent' }),
      rawRetentionDays: 90,
      now: () => FIXED_NOW,
    };
    handle = createMaintenanceHandler(deps);
  });

  afterEach(async () => {
    await harness.close();
  });

  async function seedOpportunity(overrides: {
    status?: 'new' | 'watching' | 'rejected';
    deadlineAt?: Date;
    latestScore?: number;
    detailText?: string;
    updatedAt?: Date;
  }): Promise<string> {
    sourceIdCache ??= await harness.seedSource('manual');
    const sourceId = sourceIdCache;
    const row = await harness.db.opportunity.create({
      data: {
        ...makeOpportunityInput(sourceId),
        status: overrides.status ?? 'new',
        deadlineAt: overrides.deadlineAt,
        latestScore: overrides.latestScore,
        detailText: overrides.detailText ?? null,
        updatedAt: overrides.updatedAt,
      },
    });
    return row.id;
  }

  it('hourly：到期活跃商机置 expired 并写 system 决策', async () => {
    const id = await seedOpportunity({
      status: 'watching',
      deadlineAt: new Date(FIXED_NOW.getTime() - DAY_MS),
    });

    await handle({ task: 'hourly' });

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.status).toBe('expired');
    const decision = await harness.db.decision.findFirstOrThrow({
      where: { opportunityId: id },
    });
    expect(decision.actor).toBe('system');
    expect(decision.reason).toBe('deadline_passed');
  });

  it('hourly：24 小时内截止且达标的商机写 expiring 事件，重复执行不再写', async () => {
    const id = await seedOpportunity({
      status: 'new',
      deadlineAt: new Date(FIXED_NOW.getTime() + 12 * 60 * 60 * 1000),
      latestScore: 90,
    });

    await handle({ task: 'hourly' });
    await handle({ task: 'hourly' });

    const events = await harness.db.outboxEvent.findMany({
      where: { eventType: 'opportunity.expiring', entityId: id },
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({ data: { opportunityId: id, score: 90 } });
  });

  it('daily：rejected 超期商机清空正文，老 sent 事件删除', async () => {
    const id = await seedOpportunity({
      status: 'rejected',
      detailText: '正文',
      updatedAt: new Date(FIXED_NOW.getTime() - 100 * DAY_MS),
    });
    await seedOpportunity({
      status: 'rejected',
      detailText: '保留',
      updatedAt: new Date(FIXED_NOW.getTime() - 10 * DAY_MS),
    });
    const oldSent = await harness.db.outboxEvent.create({
      data: {
        eventType: 'opportunity.analyzed',
        entityId: id,
        payload: {},
        status: 'sent',
        occurredAt: new Date(FIXED_NOW.getTime() - 31 * DAY_MS),
      },
    });

    await handle({ task: 'daily' });

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.detailText).toBeNull();
    expect(await harness.db.outboxEvent.count({ where: { id: oldSent.id } })).toBe(0);
    const kept = await harness.db.opportunity.findFirstOrThrow({
      where: { detailText: '保留' },
    });
    expect(kept.detailText).toBe('保留');
  });

  it('rescore_all：按当前策略重算并更新冗余列', async () => {
    const sourceId = await harness.seedSource('manual');
    const analysis = await harness.db.analysis.create({
      data: {
        opportunityId: (
          await harness.db.opportunity.create({
            data: { ...makeOpportunityInput(sourceId), category: 'development' },
          })
        ).id,
        type: 'project',
        status: 'succeeded',
        userPrompt: 'p',
        modelId: 'fake-model',
        skillVersion: 'project-scout@1.0.0',
        promptHash: 'x'.repeat(12),
        result: {
          commercialValue: { level: 5, confidence: 0.8, evidence: ['预算明确'] },
          techMatch: { level: 5, confidence: 0.8, evidence: ['技术栈匹配'] },
          requirementClarity: { level: 5, confidence: 0.8, evidence: ['需求明确'] },
          deliveryRisk: { level: 5, confidence: 0.8, evidence: ['风险低'] },
          aiCoverage: 0.7,
          estimatedEffort: {
            developmentHours: 50,
            testingHours: 10,
            deploymentHours: 4,
            communicationHours: 6,
            confidence: 0.7,
          },
          externalCostsCny: 300,
          complianceFlags: [],
          missingInformation: [],
          assumptions: [],
        },
      },
    });
    const score = await harness.db.score.create({
      data: {
        analysisId: analysis.id,
        totalScore: 10,
        confidence: 0.5,
        recommendation: 'no',
        breakdown: {},
        economics: {},
        inputSnapshot: {},
        scoringVersion: 'scoring@1',
      },
    });
    const opportunityId = analysis.opportunityId;
    await harness.db.opportunity.update({
      where: { id: opportunityId },
      data: { latestScoreId: score.id, latestScore: 10, latestRecommendation: 'no' },
    });

    await handle({ task: 'rescore_all' });

    const opportunity = await harness.db.opportunity.findUniqueOrThrow({
      where: { id: opportunityId },
    });
    expect(opportunity.latestScore).toBeGreaterThan(10);
    expect(await harness.db.score.count()).toBe(2);
    expect(await harness.db.outboxEvent.count()).toBe(0);
  });

  it('daily：清理超过保留期的 RL 检查日志（14 天）与事件（90 天），条目保留', async () => {
    await harness.db.rlAccount.create({
      data: { site: 'talents_ai', account: 'main', enabled: true },
    });
    const item = (id: string) => makeRlProjectItem({ id, title: `项目 ${id}` });
    await ingestRlBatch(harness.db, makeRlProjectsBatch({ items: [item('A')] }));
    await ingestRlBatch(harness.db, makeRlProjectsBatch({ items: [item('A'), item('C')] }));
    await harness.db.rlCheck.updateMany({
      data: { createdAt: new Date(FIXED_NOW.getTime() - 15 * DAY_MS) },
    });
    await harness.db.rlEvent.updateMany({
      data: { at: new Date(FIXED_NOW.getTime() - 91 * DAY_MS) },
    });

    await handle({ task: 'daily' });

    expect(await harness.db.rlCheck.count()).toBe(0);
    expect(await harness.db.rlEvent.count()).toBe(0);
    expect(await harness.db.rlItem.count()).toBe(2);
  });
});
