import { describe, expect, it } from 'vitest';

import { DECISION_REASONS } from './enums';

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
