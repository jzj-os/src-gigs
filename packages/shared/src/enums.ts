// 03-domain.md §1.3：决策原因。前端用下拉选择，可附带备注。
// accepted、completed 不需要原因。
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
export type DecisionReason =
  (typeof DECISION_REASONS)[DecisionReasonStatus][number];
