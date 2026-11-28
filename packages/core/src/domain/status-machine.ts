// 03-domain.md §1.1:业务状态机。表定义在 @os/shared(Web 端复用),
// core 只保留非法转换的断言函数。
import {
  STATUS_TRANSITIONS as SHARED_TRANSITIONS,
  type OpportunityStatus as SharedOpportunityStatus,
} from '@os/shared';

import { AppError } from '../errors';
import type { OpportunityStatus } from '../generated/enums';

export const STATUS_TRANSITIONS = SHARED_TRANSITIONS;

// 非法转换抛 INVALID_TRANSITION (409)
export function assertTransition(
  from: OpportunityStatus,
  to: OpportunityStatus,
): void {
  const allowed: readonly SharedOpportunityStatus[] | undefined =
    STATUS_TRANSITIONS[from];
  if (allowed !== undefined && allowed.includes(to)) return;
  throw new AppError('INVALID_TRANSITION', `状态不允许从 ${from} 变为 ${to}`, {
    httpStatus: 409,
    details: { from, to },
  });
}
