import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { createDomainHarness, seedSource, type DomainHarness } from '../../testing/domain-harness';
import { makeOpportunityInput } from '../../testing/factories';
import { contentHash } from '../content-hash';
import { updateOpportunityFields, type EditableFields } from './update-opportunity-fields';

const NOW = () => new Date('2026-11-28T04:00:00.000Z');

async function seedOpportunity(harness: DomainHarness): Promise<string> {
  const sourceId = await seedSource(harness.db, 'manual');
  const opp = await harness.db.opportunity.create({
    data: {
      ...makeOpportunityInput(sourceId),
      budgetText: '5000-10000',
      deadlineAt: new Date('2026-12-15T00:00:00.000Z'),
    },
  });
  return opp.id;
}

describe('updateOpportunityFields（集成）', () => {
  let harness: DomainHarness;

  beforeAll(async () => {
    harness = await createDomainHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('修改 title 后 userEditedFields 记录 title 且内容更新', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness);
    const result = await updateOpportunityFields({ ...harness.ctx, now: NOW }, id, {
      title: '新标题',
    });

    expect(result.title).toBe('新标题');
    expect(result.userEditedFields).toEqual(['title']);
  });

  it('多次修改的字段名并入 userEditedFields（去重）', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness);
    await updateOpportunityFields({ ...harness.ctx, now: NOW }, id, { title: '新标题' });
    const result = await updateOpportunityFields({ ...harness.ctx, now: NOW }, id, {
      title: '更新标题',
      description: '新描述',
    });

    expect(result.userEditedFields).toEqual(['title', 'description']);
  });

  it('改 category 时 categoryByUser 置为 true', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness);
    const result = await updateOpportunityFields({ ...harness.ctx, now: NOW }, id, {
      category: 'automation',
    });

    expect(result.category).toBe('automation');
    expect(result.categoryByUser).toBe(true);
  });

  it('与现值相同的字段不算修改', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness);
    const opp = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    const result = await updateOpportunityFields({ ...harness.ctx, now: NOW }, id, {
      title: opp.title,
    });

    expect(result.userEditedFields).toEqual([]);
  });

  it('contentHash 按新字段重算', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness);
    const result = await updateOpportunityFields({ ...harness.ctx, now: NOW }, id, {
      title: '新标题',
      deadlineAt: new Date('2026-12-20T00:00:00.000Z'),
    });
    const expected = contentHash({
      title: '新标题',
      description: result.description,
      budgetText: result.budgetText,
      deadlineAt: new Date('2026-12-20T00:00:00.000Z'),
    });
    expect(result.contentHash).toBe(expected);
  });

  it('商机不存在时抛 OPPORTUNITY_NOT_FOUND', async () => {
    await harness.reset();
    const patch: EditableFields = { title: '任意' };
    await expect(
      updateOpportunityFields(
        { ...harness.ctx, now: NOW },
        '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a',
        patch,
      ),
    ).rejects.toSatisfy((error: { code?: string }) => error.code === 'OPPORTUNITY_NOT_FOUND');
  });
});
