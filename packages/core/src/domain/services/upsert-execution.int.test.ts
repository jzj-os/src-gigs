import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import {
  createDomainHarness,
  seedSource,
  type DomainHarness,
} from '../../testing/domain-harness';
import { makeOpportunityInput } from '../../testing/factories';
import { upsertExecution } from './upsert-execution';

const NOW = () => new Date('2026-11-28T04:00:00.000Z');

async function seedOpportunity(harness: DomainHarness): Promise<string> {
  const sourceId = await seedSource(harness.db, 'manual');
  const opp = await harness.db.opportunity.create({ data: makeOpportunityInput(sourceId) });
  return opp.id;
}

describe('upsertExecution（集成）', () => {
  let harness: DomainHarness;

  beforeAll(async () => {
    harness = await createDomainHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('无记录时创建执行记录', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness);

    const result = await upsertExecution({ ...harness.ctx, now: NOW }, id, {
      contractCents: 500000,
    });

    expect(result.opportunityId).toBe(id);
    expect(result.contractCents).toBe(500000);
    expect(result.deliveryStatus).toBe('in_progress');
    expect(result.updatedAt).toEqual(NOW());
  });

  it('已有记录时更新指定字段、保留未提及字段', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness);
    await upsertExecution({ ...harness.ctx, now: NOW }, id, {
      contractCents: 500000,
      reviewNotes: '初版合同',
    });

    const result = await upsertExecution({ ...harness.ctx, now: NOW }, id, {
      deliveryStatus: 'delivered',
    });

    expect(result.deliveryStatus).toBe('delivered');
    expect(result.contractCents).toBe(500000);
    expect(result.reviewNotes).toBe('初版合同');
  });

  it('商机不存在时抛 OPPORTUNITY_NOT_FOUND', async () => {
    await harness.reset();
    await expect(
      upsertExecution({ ...harness.ctx, now: NOW }, '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a', {}),
    ).rejects.toSatisfy((error: { code?: string }) => error.code === 'OPPORTUNITY_NOT_FOUND');
  });
});
