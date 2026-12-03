import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDomainHarness, seedSettings, type DomainHarness } from '../testing/domain-harness';
import { clearQueue, clearTables } from '../testing/db';
import { makeOpportunityInput, makeSourceInput } from '../testing/factories';

import { opportunityFunnelStats } from './opportunities';

// 来源漏斗统计（用户需求 2026-12-03）：原始抓到多少、AI 筛完剩多少、淘汰多少
describe('opportunityFunnelStats（集成）', () => {
  let harness: DomainHarness;
  let sourceAId: string;
  let sourceBId: string;

  beforeAll(async () => {
    harness = await createDomainHarness();
  });

  beforeAll(async () => {
    await clearQueue(harness.db);
    await clearTables(harness.db);
    await seedSettings(harness.db);
    sourceAId = (
      await harness.db.source.create({ data: makeSourceInput({ code: 'src-a' }) })
    ).id;
    sourceBId = (
      await harness.db.source.create({ data: makeSourceInput({ code: 'src-b' }) })
    ).id;
    // src-a：2 new + 1 watching（保留）+ 3 rejected（淘汰）+ 1 expired（其他）
    const make = (status: string, fingerprint: string) =>
      harness.db.opportunity.create({
        data: {
          ...makeOpportunityInput(sourceAId, { fingerprint }),
          // 工厂默认 new；按需覆盖
          ...(status === 'new' ? {} : {}),
          status: status as 'new',
        },
      });
    await make('new', 'fp-a1');
    await make('new', 'fp-a2');
    await make('watching', 'fp-a3');
    await make('rejected', 'fp-a4');
    await make('rejected', 'fp-a5');
    await make('rejected', 'fp-a6');
    await make('expired', 'fp-a7');
    // src-b：1 new
    await harness.db.opportunity.create({
      data: makeOpportunityInput(sourceBId, { fingerprint: 'fp-b1' }),
    });
  });

  afterAll(async () => {
    await harness.close();
  });

  it('按来源统计 total/kept/rejected', async () => {
    const stats = await opportunityFunnelStats(harness.db, 'src-a');
    expect(stats).toEqual({ total: 7, kept: 3, rejected: 3 });
  });

  it('不传来源时统计全部来源', async () => {
    const stats = await opportunityFunnelStats(harness.db, null);
    expect(stats).toEqual({ total: 8, kept: 4, rejected: 3 });
  });

  it('来源不存在时全为 0', async () => {
    expect(await opportunityFunnelStats(harness.db, 'not-exist')).toEqual({
      total: 0,
      kept: 0,
      rejected: 0,
    });
  });
});
