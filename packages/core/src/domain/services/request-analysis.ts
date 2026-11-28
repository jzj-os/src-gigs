// 03-domain.md §1.2：请求分析。queued/running 时幂等返回，不重复入队
//（pg-boss singletonKey 兜底）；其余状态置 queued 并入队 analysis。
import { AppError } from '../../errors';
import type { Category } from '../../generated/enums';
import { enqueue } from '../../queue';
import type { DomainCtx } from './ctx';

export async function requestAnalysis(
  ctx: DomainCtx,
  id: string,
  forceCategory?: Category,
): Promise<void> {
  const opportunity = await ctx.db.opportunity.findUnique({ where: { id } });
  if (opportunity === null) {
    throw new AppError('OPPORTUNITY_NOT_FOUND', `商机不存在：${id}`, { httpStatus: 404 });
  }
  if (opportunity.analysisStatus === 'queued' || opportunity.analysisStatus === 'running') {
    return;
  }
  await ctx.db.opportunity.update({
    where: { id },
    data: { analysisStatus: 'queued', analysisError: null },
  });
  if (ctx.boss !== null) {
    await enqueue(
      ctx.boss,
      'analysis',
      forceCategory ? { opportunityId: id, forceCategory } : { opportunityId: id },
    );
  }
}
