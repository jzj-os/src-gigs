import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyDataRetention } from './retention';
import { createDomainHarness, makeOpportunityInput, type DomainHarness } from '@os/core/testing';

// 02-data-model.md §5：数据保留 —— rejected/expired 的正文清空；outbox 终态事件 30 天后删除。

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-29T19:30:00.000Z');

describe('applyDataRetention（集成）', () => {
  let harness: DomainHarness;
  let sourceId: string;

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    sourceId = await harness.seedSource('manual');
  });

  afterEach(async () => {
    await harness.close();
  });

  async function seedOpportunity(
    status: 'rejected' | 'expired' | 'new',
    ageDays: number,
  ): Promise<string> {
    const row = await harness.db.opportunity.create({
      data: {
        ...makeOpportunityInput(sourceId),
        status,
        detailText: '详情正文',
        rawPayload: { some: 'payload' },
        updatedAt: new Date(NOW.getTime() - ageDays * DAY_MS),
      },
    });
    return row.id;
  }

  it('rejected/expired 且超过保留期 → 正文与原始载荷置空', async () => {
    const oldRejected = await seedOpportunity('rejected', 100);
    const oldExpired = await seedOpportunity('expired', 100);

    const result = await applyDataRetention(harness.db, { now: NOW, rawRetentionDays: 90 });

    expect(result.opportunitiesCleared).toBe(2);
    for (const id of [oldRejected, oldExpired]) {
      const row = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
      expect(row.detailText).toBeNull();
      expect(row.rawPayload).toBeNull();
    }
  });

  it('保留期内或其他状态的保留正文', async () => {
    await seedOpportunity('rejected', 10);
    await seedOpportunity('new', 100);

    const result = await applyDataRetention(harness.db, { now: NOW, rawRetentionDays: 90 });

    expect(result.opportunitiesCleared).toBe(0);
    const rows = await harness.db.opportunity.findMany();
    expect(rows.every((row) => row.detailText === '详情正文')).toBe(true);
  });

  it('outbox sent/skipped/dead 且 30 天前 → 删除；pending/failed 保留', async () => {
    const old = new Date(NOW.getTime() - 31 * DAY_MS);
    const recent = new Date(NOW.getTime() - 1 * DAY_MS);
    for (const [status, occurredAt] of [
      ['sent', old],
      ['skipped', old],
      ['dead', old],
      ['sent', recent],
      ['pending', old],
      ['failed', old],
    ] as const) {
      await harness.db.outboxEvent.create({
        data: {
          eventType: 'opportunity.analyzed',
          entityId: makeOpportunityInput(sourceId).sourceExternalId ?? 'x',
          payload: {},
          status,
          occurredAt,
        },
      });
    }

    const result = await applyDataRetention(harness.db, { now: NOW, rawRetentionDays: 90 });

    expect(result.eventsDeleted).toBe(3);
  });
});
