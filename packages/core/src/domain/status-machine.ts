// 03-domain.md §1.1：业务状态机
import { AppError } from '../errors';
import type { OpportunityStatus } from '../generated/enums';

// completed 没有任何出边
export const STATUS_TRANSITIONS: Readonly<
  Record<OpportunityStatus, readonly OpportunityStatus[]>
> = {
  new: ['following', 'watching', 'rejected', 'accepted', 'expired'],
  following: ['watching', 'accepted', 'rejected', 'expired'],
  watching: ['following', 'accepted', 'rejected', 'expired'],
  accepted: ['completed', 'rejected'],
  rejected: ['watching'],
  expired: ['following'],
  completed: [],
};

// 非法转换抛 INVALID_TRANSITION (409)
export function assertTransition(from: OpportunityStatus, to: OpportunityStatus): void {
  const allowed = STATUS_TRANSITIONS[from];
  if (allowed !== undefined && allowed.includes(to)) return;
  throw new AppError('INVALID_TRANSITION', `状态不允许从 ${from} 变为 ${to}`, {
    httpStatus: 409,
    details: { from, to },
  });
}
