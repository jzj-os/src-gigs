// 03-domain.md §8：upsertExecution — 按 opportunityId upsert execution_records。
import { AppError } from '../../errors';
import type { ExecutionRecord } from '../../generated/client';
import type { Prisma } from '../../generated/client';
import type { DomainCtx } from './ctx';

export type ExecutionInput = Partial<{
  contractCents: number | null;
  platformFeeCents: number;
  toolCostCents: number;
  otherCostCents: number;
  actualHours: number | null;
  deliveryStatus: 'in_progress' | 'delivered' | 'cancelled';
  reviewNotes: string | null;
}>;

export async function upsertExecution(
  ctx: DomainCtx,
  id: string,
  input: ExecutionInput,
): Promise<ExecutionRecord> {
  const opportunity = await ctx.db.opportunity.findUnique({ where: { id }, select: { id: true } });
  if (opportunity === null) {
    throw new AppError('OPPORTUNITY_NOT_FOUND', `商机不存在：${id}`, { httpStatus: 404 });
  }
  const updatedAt = ctx.now();
  const data: Prisma.ExecutionRecordUpdateInput = { ...input, updatedAt };
  return ctx.db.executionRecord.upsert({
    where: { opportunityId: id },
    create: { ...input, opportunityId: id, updatedAt },
    update: data,
  });
}
