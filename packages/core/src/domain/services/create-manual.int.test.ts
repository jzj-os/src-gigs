import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import type { NormalizedOpportunity } from '@os/shared';

import { createDomainHarness, seedSource, type DomainHarness } from '../../testing/domain-harness';
import { makeNormalizedOpportunity } from './create-manual.fixtures';
import { createManualOpportunity } from './create-manual-opportunity';

const NOW = () => new Date('2026-11-28T04:00:00.000Z');

async function analysisJobCount(harness: DomainHarness): Promise<number> {
  const rows = await harness.db.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*) AS count FROM pgboss.job WHERE name = 'analysis'
  `;
  const first = rows[0];
  return first === undefined ? 0 : Number(first.count);
}

describe('createManualOpportunity（集成）', () => {
  let harness: DomainHarness;

  beforeAll(async () => {
    harness = await createDomainHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  // reset 清空全部表，manual 来源需要随种子恢复
  const resetWithManualSource = async (): Promise<void> => {
    await harness.reset();
    await seedSource(harness.db, 'manual');
  };

  it('录入成功：source=manual、写 created 事件、autoAnalyze 置 queued 并入队', async () => {
    await resetWithManualSource();
    const result = await createManualOpportunity(
      { ...harness.ctx, now: NOW },
      makeNormalizedOpportunity(),
    );

    expect(result.status).toBe('new');
    expect(result.analysisStatus).toBe('queued');
    expect(result.sourceExternalId).toBeNull();
    const event = await harness.db.outboxEvent.findFirstOrThrow({
      where: { eventType: 'opportunity.created', entityId: result.id },
    });
    expect(event.payload).toMatchObject({
      eventType: 'opportunity.created',
      data: {
        opportunityId: result.id,
        sourceCode: 'manual',
        title: '为企业搭建客户管理平台',
        budgetText: '5000-10000',
        url: 'https://example.com/order/1',
      },
    });
    expect(await analysisJobCount(harness)).toBe(1);
  });

  it('autoAnalyze=false 时 analysisStatus=none 且不入队，但仍写 created 事件', async () => {
    await resetWithManualSource();
    const { PreferenceSchema } = await import('@os/shared');
    const preference = PreferenceSchema.parse({ autoAnalyze: false });
    await harness.db.setting.update({ where: { id: 'default' }, data: { preference } });

    const result = await createManualOpportunity(
      { ...harness.ctx, now: NOW },
      makeNormalizedOpportunity(),
    );

    expect(result.analysisStatus).toBe('none');
    expect(await harness.db.outboxEvent.count({ where: { entityId: result.id } })).toBe(1);
    expect(await analysisJobCount(harness)).toBe(0);

    await resetWithManualSource();
  });

  it('被预筛排除时 analysisStatus=skipped、记录原因、无事件不入队', async () => {
    await resetWithManualSource();
    const input = makeNormalizedOpportunity({ budgetMaxCents: 50000 });
    const result = await createManualOpportunity({ ...harness.ctx, now: NOW }, input);

    expect(result.analysisStatus).toBe('skipped');
    expect(result.prefilterReason).toBe('budget_below_min');
    expect(await harness.db.outboxEvent.count()).toBe(0);
    expect(await analysisJobCount(harness)).toBe(0);
  });

  it('boss 为 null 时置 queued 但不入队', async () => {
    await resetWithManualSource();
    const result = await createManualOpportunity(
      { ...harness.ctx, now: NOW, boss: null },
      makeNormalizedOpportunity(),
    );

    expect(result.analysisStatus).toBe('queued');
    expect(await analysisJobCount(harness)).toBe(0);
  });

  it('事件写入失败时业务变更回滚（事务性）', async () => {
    await resetWithManualSource();
    const failingCtx = {
      ...harness.ctx,
      now: NOW,
      appendEvent: () => Promise.reject(new Error('事件写入失败')),
    };
    await expect(createManualOpportunity(failingCtx, makeNormalizedOpportunity())).rejects.toThrow(
      '事件写入失败',
    );
    expect(await harness.db.opportunity.count()).toBe(0);
    expect(await harness.db.outboxEvent.count()).toBe(0);
  });
});
