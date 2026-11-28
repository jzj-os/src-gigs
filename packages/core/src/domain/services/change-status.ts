// 03-domain.md §8：changeStatus — assertTransition → 更新 status → 写 decision；
// accepted 自动创建空 ExecutionRecord；completed 校验交付状态。
import { AppError } from '../../errors';
import type { Opportunity } from '../../generated/models';
import type { OpportunityStatus } from '../../generated/enums';
import { assertTransition } from '../status-machine';
import type { DomainCtx } from './ctx';

const CLOSED_DELIVERY_STATUSES = ['delivered', 'cancelled'] as const;

export async function changeStatus(
  ctx: DomainCtx,
  id: string,
  to: OpportunityStatus,
  reason?: string,
  notes?: string,
): Promise<Opportunity> {
  return ctx.db.$transaction(async (tx) => {
    const opportunity = await tx.opportunity.findUnique({ where: { id } });
    if (opportunity === null) {
      throw new AppError('OPPORTUNITY_NOT_FOUND', `商机不存在：${id}`, { httpStatus: 404 });
    }
    assertTransition(opportunity.status, to);
    if (to === 'completed') {
      await assertDeliveryClosed(tx, id);
    }
    const updated = await tx.opportunity.update({
      where: { id },
      data: { status: to },
    });
    await tx.decision.create({
      data: {
        opportunityId: id,
        fromStatus: opportunity.status,
        toStatus: to,
        reason,
        notes,
        actor: ctx.actor,
        createdAt: ctx.now(),
      },
    });
    if (to === 'accepted') {
      await tx.executionRecord.create({ data: { opportunityId: id } });
    }
    return updated;
  });
}

type TxClient = Parameters<Parameters<import('../../db/client').Db['$transaction']>[0]>[0];

// 03 §1.1：转为 completed 要求 deliveryStatus 为 delivered 或 cancelled
async function assertDeliveryClosed(tx: TxClient, opportunityId: string): Promise<void> {
  const execution = await tx.executionRecord.findUnique({ where: { opportunityId } });
  if (
    execution === null ||
    !CLOSED_DELIVERY_STATUSES.includes(execution.deliveryStatus as (typeof CLOSED_DELIVERY_STATUSES)[number])
  ) {
    throw new AppError(
      'INVALID_TRANSITION',
      '转为 completed 要求执行记录的交付状态为 delivered 或 cancelled',
      { httpStatus: 409, details: { opportunityId } },
    );
  }
}
