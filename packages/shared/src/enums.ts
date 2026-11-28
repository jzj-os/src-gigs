import type { OpportunityStatus } from './api/opportunities';

// 03-domain.md §1.1：业务状态机。Web 端据此渲染可用的目标状态操作，
// core 的 assertTransition 复用同一份定义，避免双份维护。
export const STATUS_TRANSITIONS: Readonly<Record<OpportunityStatus, readonly OpportunityStatus[]>> =
  {
    new: ['following', 'watching', 'rejected', 'accepted', 'expired'],
    following: ['watching', 'accepted', 'rejected', 'expired'],
    watching: ['following', 'accepted', 'rejected', 'expired'],
    accepted: ['completed', 'rejected'],
    rejected: ['watching'],
    expired: ['following'],
    completed: [],
  };
export const DECISION_REASONS = {
  rejected: [
    'budget_too_low',
    'scope_unclear',
    'tech_mismatch',
    'too_much_communication',
    'high_risk',
    'compliance_concern',
    'no_capacity',
    'other',
  ],
  following: ['high_score', 'good_fit', 'repeatable', 'other'],
  watching: ['need_more_info', 'waiting_client', 'other'],
  expired: ['deadline_passed', 'source_closed', 'other'],
} as const;

/** 可以填写决策原因的状态 */
export type DecisionReasonStatus = keyof typeof DECISION_REASONS;

/** 全部决策原因的联合类型 */
export type DecisionReason = (typeof DECISION_REASONS)[DecisionReasonStatus][number];
