import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import type { AnalysisStatus } from '../../generated/enums';
import { createDomainHarness, seedSource, type DomainHarness } from '../../testing/domain-harness';
import { makeOpportunityInput } from '../../testing/factories';
import { requestAnalysis } from './request-analysis';

async function seedOpportunity(
  harness: DomainHarness,
  analysisStatus: AnalysisStatus,
): Promise<string> {
  const sourceId = await seedSource(harness.db, 'manual');
  const opp = await harness.db.opportunity.create({
    data: { ...makeOpportunityInput(sourceId), analysisStatus },
  });
  return opp.id;
}

async function queuedJobCount(harness: DomainHarness): Promise<number> {
  const rows = await harness.db.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*) AS count FROM pgboss.job WHERE name = 'analysis'
  `;
  const first = rows[0];
  return first === undefined ? 0 : Number(first.count);
}

describe('requestAnalysis（集成）', () => {
  let harness: DomainHarness;

  beforeAll(async () => {
    harness = await createDomainHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('none 时置为 queued 并入队 analysis', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness, 'none');

    await requestAnalysis(harness.ctx, id);

    const opp = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opp.analysisStatus).toBe('queued');
    expect(await queuedJobCount(harness)).toBe(1);
  });

  it.each(['queued', 'running'] as const)(
    'analysisStatus=%s 时幂等返回，不重复入队',
    async (status) => {
      await harness.reset();
      const id = await seedOpportunity(harness, status);

      await requestAnalysis(harness.ctx, id);

      const opp = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
      expect(opp.analysisStatus).toBe(status);
      expect(await queuedJobCount(harness)).toBe(0);
    },
  );

  it.each(['done', 'failed', 'needs_review', 'skipped'] as const)(
    'analysisStatus=%s 时重新置为 queued 并入队',
    async (status) => {
      await harness.reset();
      const id = await seedOpportunity(harness, status);

      await requestAnalysis(harness.ctx, id);

      const opp = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
      expect(opp.analysisStatus).toBe('queued');
      expect(await queuedJobCount(harness)).toBe(1);
    },
  );

  it('boss 为 null 时只置 queued，不入队', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness, 'none');

    await requestAnalysis({ ...harness.ctx, boss: null }, id);

    const opp = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opp.analysisStatus).toBe('queued');
    expect(await queuedJobCount(harness)).toBe(0);
  });

  it('forceCategory 传入任务 payload', async () => {
    await harness.reset();
    const id = await seedOpportunity(harness, 'none');

    await requestAnalysis(harness.ctx, id, 'automation');

    const rows = await harness.db.$queryRaw<Array<{ data: unknown }>>`
      SELECT data FROM pgboss.job WHERE name = 'analysis' LIMIT 1
    `;
    const first = rows[0];
    expect(first?.data).toEqual({ opportunityId: id, forceCategory: 'automation' });
  });

  it('商机不存在时抛 OPPORTUNITY_NOT_FOUND', async () => {
    await harness.reset();
    await expect(
      requestAnalysis(harness.ctx, '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a'),
    ).rejects.toSatisfy((error: { code?: string }) => error.code === 'OPPORTUNITY_NOT_FOUND');
  });
});
