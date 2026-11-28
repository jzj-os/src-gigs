// 03-domain.md §8：updateOpportunityFields — 改过的字段名并入 userEditedFields；
// 改 category 时 categoryByUser=true；contentHash 按（title|description|budgetText|deadlineAt）重算。
import { AppError } from '../../errors';
import type { Opportunity } from '../../generated/client';
import type { Category } from '../../generated/enums';
import { contentHash } from '../content-hash';
import type { DomainCtx } from './ctx';

export type EditableFields = Partial<{
  title: string;
  description: string;
  budgetMinCents: number | null;
  budgetMaxCents: number | null;
  durationDays: number | null;
  deadlineAt: Date | null;
  tags: string[];
  category: Category;
}>;

function changedFields(opportunity: Opportunity, patch: EditableFields): string[] {
  const changed: string[] = [];
  if (patch.title !== undefined && patch.title !== opportunity.title) changed.push('title');
  if (patch.description !== undefined && patch.description !== opportunity.description) {
    changed.push('description');
  }
  if (patch.budgetMinCents !== undefined && patch.budgetMinCents !== opportunity.budgetMinCents) {
    changed.push('budgetMinCents');
  }
  if (patch.budgetMaxCents !== undefined && patch.budgetMaxCents !== opportunity.budgetMaxCents) {
    changed.push('budgetMaxCents');
  }
  if (patch.durationDays !== undefined && patch.durationDays !== opportunity.durationDays) {
    changed.push('durationDays');
  }
  if (
    patch.deadlineAt !== undefined &&
    (patch.deadlineAt?.getTime() ?? null) !== (opportunity.deadlineAt?.getTime() ?? null)
  ) {
    changed.push('deadlineAt');
  }
  if (patch.tags !== undefined && JSON.stringify(patch.tags) !== JSON.stringify(opportunity.tags)) {
    changed.push('tags');
  }
  if (patch.category !== undefined && patch.category !== opportunity.category) {
    changed.push('category');
  }
  return changed;
}

export async function updateOpportunityFields(
  ctx: DomainCtx,
  id: string,
  patch: EditableFields,
): Promise<Opportunity> {
  return ctx.db.$transaction(async (tx) => {
    const opportunity = await tx.opportunity.findUnique({ where: { id } });
    if (opportunity === null) {
      throw new AppError('OPPORTUNITY_NOT_FOUND', `商机不存在：${id}`, { httpStatus: 404 });
    }
    const changed = changedFields(opportunity, patch);
    const next = {
      ...opportunity,
      ...patch,
    };
    const updated = await tx.opportunity.update({
      where: { id },
      data: {
        ...patch,
        userEditedFields: [...new Set([...opportunity.userEditedFields, ...changed])],
        categoryByUser: changed.includes('category') ? true : opportunity.categoryByUser,
        contentHash: contentHash({
          title: next.title,
          description: next.description,
          budgetText: opportunity.budgetText,
          deadlineAt: next.deadlineAt,
        }),
      },
    });
    return updated;
  });
}
