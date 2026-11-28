import { describe, expect, it } from 'vitest';

import { AppError } from '../errors';
import { OpportunityStatus } from '../generated/enums';
import { assertTransition, STATUS_TRANSITIONS } from './status-machine';

const ALL: OpportunityStatus[] = Object.values(OpportunityStatus);

// 03-domain.md §1.1：全部合法转换
const LEGAL: ReadonlyArray<readonly [OpportunityStatus, OpportunityStatus]> = [
  ['new', 'following'],
  ['new', 'watching'],
  ['new', 'rejected'],
  ['new', 'accepted'],
  ['new', 'expired'],
  ['following', 'watching'],
  ['following', 'accepted'],
  ['following', 'rejected'],
  ['following', 'expired'],
  ['watching', 'following'],
  ['watching', 'accepted'],
  ['watching', 'rejected'],
  ['watching', 'expired'],
  ['accepted', 'completed'],
  ['accepted', 'rejected'],
  ['rejected', 'watching'],
  ['expired', 'following'],
];

describe('STATUS_TRANSITIONS', () => {
  it('每个状态都在表中（含 completed 的空数组）', () => {
    expect(Object.keys(STATUS_TRANSITIONS).sort()).toEqual([...ALL].sort());
  });

  it('合法转换与 03 §1.1 一致', () => {
    for (const [from, to] of LEGAL) {
      expect(STATUS_TRANSITIONS[from]).toContain(to);
    }
  });

  it.each(LEGAL)('%s → %s 是合法转换（assertTransition 不抛错）', (from, to) => {
    expect(() => assertTransition(from, to)).not.toThrow();
  });
});

// 全部非法转换 = 全部有序对 - 合法转换（不含自转换）
const ILLEGAL: ReadonlyArray<readonly [OpportunityStatus, OpportunityStatus]> = ALL.flatMap(
  (from) =>
    ALL.filter((to) => to !== from && !LEGAL.some(([f, t]) => f === from && t === to)).map(
      (to) => [from, to] as const,
    ),
);

function expectInvalidTransition(from: OpportunityStatus, to: OpportunityStatus): void {
  try {
    assertTransition(from, to);
    expect.unreachable(`应抛出 INVALID_TRANSITION：${from} → ${to}`);
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    if (error instanceof AppError) {
      expect(error.code).toBe('INVALID_TRANSITION');
      expect(error.httpStatus).toBe(409);
    }
  }
}

describe('assertTransition 非法转换', () => {
  it.each(ILLEGAL)('%s → %s 抛 INVALID_TRANSITION (409)', (from, to) => {
    expectInvalidTransition(from, to);
  });

  it('自转换同样非法', () => {
    expectInvalidTransition('new', 'new');
  });

  it('completed 没有任何出边', () => {
    expect(STATUS_TRANSITIONS.completed).toEqual([]);
  });
});
