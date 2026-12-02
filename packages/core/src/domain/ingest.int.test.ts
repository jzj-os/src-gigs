import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { createDomainHarness, seedSource, type DomainHarness } from '../testing/domain-harness';
import type { Opportunity } from '../generated/client';

import { makeCollectedItem } from './ingest.fixtures';
import { ingestCollected } from './ingest';

const NOW = () => new Date('2026-11-28T04:00:00.000Z');

async function analysisJobCount(db: DomainHarness['db']): Promise<number> {
  const rows = await db.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*) AS count FROM pgboss.job WHERE name = 'analysis'
  `;
  const first = rows[0];
  return first === undefined ? 0 : Number(first.count);
}

async function seedCollectedSource(harness: DomainHarness, code: string): Promise<string> {
  await harness.reset();
  return seedSource(harness.db, code);
}

async function getOpp(harness: DomainHarness, externalId: string): Promise<Opportunity> {
  return harness.db.opportunity.findFirstOrThrow({
    where: { sourceExternalId: externalId },
  });
}

describe('ingestCollected（集成）', () => {
  let harness: DomainHarness;

  beforeAll(async () => {
    harness = await createDomainHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('新建路径：created=1，写 created 事件，autoAnalyze 置 queued 并入队', async () => {
    const sourceId = await seedCollectedSource(harness, 'zbj');
    const item = makeCollectedItem({ externalId: 'ext-new-1' });

    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [item]);

    expect(stats).toEqual({ created: 1, updated: 0, skipped: 0, detailFailed: 0 });
    const opp = await harness.db.opportunity.findFirstOrThrow({ where: { sourceId } });
    expect(opp.analysisStatus).toBe('queued');
    const event = await harness.db.outboxEvent.findFirstOrThrow({ where: { entityId: opp.id } });
    expect(event.eventType).toBe('opportunity.created');
    expect(await analysisJobCount(harness.db)).toBe(1);
  });

  it('更新路径：contentHash 变化时更新可变字段并计入 updated', async () => {
    await seedCollectedSource(harness, 'zbj');
    await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [
      makeCollectedItem({ externalId: 'ext-upd-1' }),
    ]);

    const changed = makeCollectedItem({
      externalId: 'ext-upd-1',
      title: '客户管理平台（二期）',
      budgetMaxCents: 300000,
      budgetText: '5000-30000',
      description: '新增移动端需求，需要 TypeScript 与 React 经验',
    });
    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [changed]);

    expect(stats).toEqual({ created: 0, updated: 1, skipped: 0, detailFailed: 0 });
    const after = await getOpp(harness, 'ext-upd-1');
    expect(after.title).toBe(changed.title);
    expect(after.budgetMaxCents).toBe(300000);
    expect(after.budgetText).toBe('5000-30000');
    expect(after.lastSeenAt).toEqual(NOW());
  });

  it('内容未变化时只更新 lastSeenAt，计入 skipped', async () => {
    await seedCollectedSource(harness, 'zbj');
    const item = makeCollectedItem({ externalId: 'ext-same-1' });
    await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [item]);

    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [item]);

    expect(stats).toEqual({ created: 0, updated: 0, skipped: 1, detailFailed: 0 });
    const after = await getOpp(harness, 'ext-same-1');
    expect(after.lastSeenAt).toEqual(NOW());
    expect(after.title).toBe(item.title);
  });

  it('内容未变化但标签新增时更新 tags，计入 updated（不触发重分析）', async () => {
    // 设计扩展（2026-12-01）：tags 是展示性元数据（八戒兼职的工作日期等
    // 要求项在详情页），随采集合并更新；不改 contentHash，避免无谓重分析
    await seedCollectedSource(harness, 'zbj');
    const item = makeCollectedItem({ externalId: 'ext-same-2' });
    await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [item]);

    const withNewTags = { ...item, tags: ['工作日期:长期', '工作地点:在线'] };
    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [withNewTags]);

    expect(stats).toEqual({ created: 0, updated: 1, skipped: 0, detailFailed: 0 });
    const after = await getOpp(harness, 'ext-same-2');
    expect(after.tags).toEqual(['工作日期:长期', '工作地点:在线']);
    expect(after.analyzedContentHash).toBeNull();
  });

  it('跳过用户修改字段：title 已编辑时不覆盖、contentHash 更新、计入 skipped', async () => {
    await seedCollectedSource(harness, 'zbj');
    await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [
      makeCollectedItem({ externalId: 'ext-edit-1' }),
    ]);
    const existing = await harness.db.opportunity.findFirstOrThrow({
      where: { sourceExternalId: 'ext-edit-1' },
    });
    await harness.db.opportunity.update({
      where: { id: existing.id },
      data: { title: '用户改过的标题', userEditedFields: ['title'] },
    });

    const changed = makeCollectedItem({
      externalId: 'ext-edit-1',
      title: '采集到的新标题',
    });
    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [changed]);

    expect(stats).toEqual({ created: 0, updated: 0, skipped: 1, detailFailed: 0 });
    const after = await getOpp(harness, 'ext-edit-1');
    expect(after.title).toBe('用户改过的标题');
    expect(after.description).toBe(changed.description);
    expect(after.userEditedFields).toEqual(['title']);
  });

  it('同来源同指纹不标记跨来源重复（§3.3 只看不同 source）', async () => {
    await seedCollectedSource(harness, 'zbj');
    const item = makeCollectedItem({ externalId: 'ext-fp-1' });
    await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [item]);

    const sameContent = makeCollectedItem({ externalId: 'ext-fp-2' });
    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [sameContent]);

    expect(stats.created).toBe(1);
    const second = await getOpp(harness, 'ext-fp-2');
    expect(second.duplicateOfId).toBeNull();
    expect(second.analysisStatus).toBe('queued');
  });

  it('预筛排除的条目直接建为 rejected 状态（强理由淘汰，用户需求 2026-12-01）', async () => {
    await seedCollectedSource(harness, 'zbj');
    const item = makeCollectedItem({
      externalId: 'ext-lowbudget',
      budgetText: '50元',
      budgetMinCents: 5000,
      budgetMaxCents: 5000,
    });
    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [item]);
    expect(stats.skipped).toBe(1);
    const after = await getOpp(harness, 'ext-lowbudget');
    expect(after.status).toBe('rejected');
    expect(after.prefilterReason).toBe('budget_below_min');
  });

  it('跨来源重复：标记 duplicateOfId 与 prefilterReason，计入 skipped', async () => {
    await seedCollectedSource(harness, 'zbj');
    await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [
      makeCollectedItem({ externalId: 'ext-dup-1' }),
    ]);

    await seedSource(harness.db, 'programmer_inn');
    const crossSource = makeCollectedItem({
      externalId: 'ext-dup-2',
      title: '为企业搭建客户管理平台',
      description: '需要 TypeScript 与 React 经验',
    });
    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'programmer_inn', [
      crossSource,
    ]);

    expect(stats).toEqual({ created: 0, updated: 0, skipped: 1, detailFailed: 0 });
    const dup = await getOpp(harness, 'ext-dup-2');
    expect(dup.analysisStatus).toBe('skipped');
    expect(dup.prefilterReason).toBe('duplicate');
    const original = await getOpp(harness, 'ext-dup-1');
    expect(dup.duplicateOfId).toBe(original.id);
  });

  it('预筛排除：过期商机置 skipped 并记录原因', async () => {
    await seedCollectedSource(harness, 'zbj');
    const item = makeCollectedItem({
      externalId: 'ext-expired-1',
      deadlineAt: new Date('2026-11-01T00:00:00.000Z'),
    });

    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [item]);

    expect(stats).toEqual({ created: 0, updated: 0, skipped: 1, detailFailed: 0 });
    const opp = await getOpp(harness, 'ext-expired-1');
    expect(opp.analysisStatus).toBe('skipped');
    expect(opp.prefilterReason).toBe('expired');
  });

  it('单条失败继续：detailFailed 计数且不影响其他条目', async () => {
    await seedCollectedSource(harness, 'zbj');
    const bad = makeCollectedItem({
      externalId: 'ext-bad-1',
      deadlineAt: new Date('not-a-date'),
    });
    const good = makeCollectedItem({ externalId: 'ext-good-1' });

    const stats = await ingestCollected({ ...harness.ctx, now: NOW }, 'zbj', [bad, good]);

    expect(stats).toEqual({ created: 1, updated: 0, skipped: 0, detailFailed: 1 });
    expect(await getOpp(harness, 'ext-good-1')).not.toBeNull();
    expect(await harness.db.opportunity.count({ where: { sourceExternalId: 'ext-bad-1' } })).toBe(
      0,
    );
  });
});
