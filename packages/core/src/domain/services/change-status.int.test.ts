import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { createDomainHarness, seedSource, type DomainHarness } from '../../testing/domain-harness';
import { makeOpportunityInput } from '../../testing';
import { changeStatus } from './change-status';

// 2026-11-28 12:00 Asia/Shanghai
const NOW = () => new Date('2026-11-28T04:00:00.000Z');

async function seedOpportunity(harness: DomainHarness, sourceCode: string): Promise<string> {
  const sourceId = await seedSource(harness.db, sourceCode);
  const opp = await harness.db.opportunity.create({
    data: makeOpportunityInput(sourceId),
  });
  return opp.id;
}

describe('changeStatus（集成）', () => {
  let harness: DomainHarness;

  beforeAll(async () => {
    harness = await createDomainHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('new → following 更新状态并写 decision（actor/reason/notes/from/to）', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness, 'manual');
    const result = await changeStatus(
      { ...harness.ctx, now: NOW },
      id,
      'following',
      'good_fit',
      '值得跟进',
    );

    expect(result.status).toBe('following');
    const decision = await harness.db.decision.findFirstOrThrow({ where: { opportunityId: id } });
    expect(decision.fromStatus).toBe('new');
    expect(decision.toStatus).toBe('following');
    expect(decision.reason).toBe('good_fit');
    expect(decision.notes).toBe('值得跟进');
    expect(decision.actor).toBe('user');
  });

  it('转为 accepted 时自动创建空执行记录（deliveryStatus=in_progress）', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness, 'manual');
    await changeStatus({ ...harness.ctx, now: NOW }, id, 'accepted');

    const execution = await harness.db.executionRecord.findUniqueOrThrow({
      where: { opportunityId: id },
    });
    expect(execution.deliveryStatus).toBe('in_progress');
    expect(execution.contractCents).toBeNull();
  });

  it('accepted → completed 且交付状态为 delivered 时成功', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness, 'manual');
    await changeStatus({ ...harness.ctx, now: NOW }, id, 'accepted');
    await harness.db.executionRecord.update({
      where: { opportunityId: id },
      data: { deliveryStatus: 'delivered' },
    });

    const result = await changeStatus({ ...harness.ctx, now: NOW }, id, 'completed');
    expect(result.status).toBe('completed');
  });

  it('accepted → completed 但交付状态为 in_progress 时抛 INVALID_TRANSITION (409)', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness, 'manual');
    await changeStatus({ ...harness.ctx, now: NOW }, id, 'accepted');

    await expect(changeStatus({ ...harness.ctx, now: NOW }, id, 'completed')).rejects.toSatisfy(
      (error: { code?: string; httpStatus?: number }) =>
        error.code === 'INVALID_TRANSITION' && error.httpStatus === 409,
    );
    const opp = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opp.status).toBe('accepted');
    expect(await harness.db.decision.count({ where: { opportunityId: id } })).toBe(1);
  });

  it('非法转换 new → completed 抛 INVALID_TRANSITION 且不写 decision', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness, 'manual');

    await expect(changeStatus({ ...harness.ctx, now: NOW }, id, 'completed')).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'INVALID_TRANSITION',
    );
    expect(await harness.db.decision.count({ where: { opportunityId: id } })).toBe(0);
    const opp = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opp.status).toBe('new');
  });

  it('商机不存在时抛 OPPORTUNITY_NOT_FOUND', async () => {
    await harness.reset();
    const missingId = '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a';
    await expect(
      changeStatus({ ...harness.ctx, now: NOW }, missingId, 'following'),
    ).rejects.toSatisfy((error: { code?: string }) => error.code === 'OPPORTUNITY_NOT_FOUND');
  });
});
