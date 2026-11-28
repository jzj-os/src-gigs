import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createDomainHarness, seedSettings, type DomainHarness } from '../testing/domain-harness';
import { clearQueue, clearTables } from '../testing/db';
import { makeSourceInput, makeOpportunityInput } from '../testing/factories';
import { findRecentItems, touchOpportunitiesLastSeen } from './collected-items';

const NOW = new Date('2026-11-28T04:00:00.000Z');

describe('collected-items DB 辅助（集成）', () => {
  let harness: DomainHarness;
  let sourceId: string;

  beforeAll(async () => {
    harness = await createDomainHarness();
  });

  beforeEach(async () => {
    await clearQueue(harness.db);
    await clearTables(harness.db);
    await seedSettings(harness.db);
    const source = await harness.db.source.create({
      data: makeSourceInput({ code: 'test-src', enabled: true }),
    });
    sourceId = source.id;
  });

  afterAll(async () => {
    await harness.close();
  });

  function makeItem(externalId: string) {
    return { ...makeOpportunityInput(sourceId), sourceExternalId: externalId };
  }

  it('窗口内的项返回 externalId 与 lastSeenAt', async () => {
    await harness.db.opportunity.create({ data: makeItem('ext-0001') });
    const recent = await findRecentItems(
      harness.db,
      sourceId,
      ['ext-0001'],
      new Date(NOW.getTime() - 3600_000),
    );
    expect(recent).toEqual([{ externalId: 'ext-0001', lastSeenAt: expect.any(Date) }]);
  });

  it('窗口外的项不返回', async () => {
    const created = await harness.db.opportunity.create({ data: makeItem('ext-0002') });
    await harness.db.opportunity.update({
      where: { id: created.id },
      data: { lastSeenAt: new Date(NOW.getTime() - 30 * 3600_000) },
    });
    const recent = await findRecentItems(
      harness.db,
      sourceId,
      ['ext-0002'],
      new Date(NOW.getTime() - 25 * 3600_000),
    );
    // lastSeenAt 在 25 小时窗口之外
    expect(recent).toEqual([]);
  });

  it('touch 更新命中项的 lastSeenAt 并返回计数', async () => {
    await harness.db.opportunity.create({ data: makeItem('ext-0003') });
    const count = await touchOpportunitiesLastSeen(
      harness.db,
      sourceId,
      ['ext-0003', 'ext-9999'],
      NOW,
    );
    expect(count).toBe(1);
    const row = await harness.db.opportunity.findFirstOrThrow({});
    expect(row.lastSeenAt).toEqual(NOW);
  });
});
