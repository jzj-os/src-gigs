import { describe, expect, it } from 'vitest';

import { OpportunityStatusSchema } from './api/opportunities';
import { DECISION_REASONS, STATUS_TRANSITIONS } from './enums';

describe('DECISION_REASONS', () => {
  it('rejected 的原因为 03 §1.3 定义的 8 项', () => {
    expect(DECISION_REASONS.rejected).toEqual([
      'budget_too_low',
      'scope_unclear',
      'tech_mismatch',
      'too_much_communication',
      'high_risk',
      'compliance_concern',
      'no_capacity',
      'other',
    ]);
  });

  it('following / watching / expired 的原因与 03 §1.3 一致', () => {
    expect(DECISION_REASONS.following).toEqual(['high_score', 'good_fit', 'repeatable', 'other']);
    expect(DECISION_REASONS.watching).toEqual(['need_more_info', 'waiting_client', 'other']);
    expect(DECISION_REASONS.expired).toEqual(['deadline_passed', 'source_closed', 'other']);
  });

  it('accepted 与 completed 不需要原因', () => {
    expect(Object.keys(DECISION_REASONS)).not.toContain('accepted');
    expect(Object.keys(DECISION_REASONS)).not.toContain('completed');
  });
});

describe('STATUS_TRANSITIONS', () => {
  it('覆盖 OpportunityStatusSchema 的全部状态', () => {
    const statuses = OpportunityStatusSchema.options;
    expect(Object.keys(STATUS_TRANSITIONS).sort()).toEqual([...statuses].sort());
  });

  it('与 03 §1.1 状态机一致', () => {
    expect(STATUS_TRANSITIONS.new).toEqual([
      'following',
      'watching',
      'rejected',
      'accepted',
      'expired',
    ]);
    expect(STATUS_TRANSITIONS.completed).toEqual([]);
    expect(STATUS_TRANSITIONS.rejected).toEqual(['watching']);
    expect(STATUS_TRANSITIONS.expired).toEqual(['following']);
  });
});
