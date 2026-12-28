import { describe, expect, it } from 'vitest';

import { diffRlItems, isAlertingEvent, type RlDiffInput, type RlExistingItem } from './diff';

// 10-rl-monitor.md「数据与变化判定」：首次基线不推新增；新发现 / 现可参与 / 重新开放 /
// 再次出现 / 本轮未见 / 持续未见 / 截止提前 的判定，全部是纯函数。
function existing(overrides: Partial<RlExistingItem> & { itemKey: string }): RlExistingItem {
  return {
    id: `row-${overrides.itemKey}`,
    state: 'open',
    deadline: null,
    missStreak: 0,
    changeSeq: 1,
    ...overrides,
  };
}

function incoming(itemKey: string, state: string | null = 'open', deadline: Date | null = null) {
  return {
    identity: { itemKey, keyKind: 'id' as const },
    data: { title: `标题 ${itemKey}`, state, deadline },
  };
}

function diff(partial: Partial<RlDiffInput>): ReturnType<typeof diffRlItems> {
  return diffRlItems({ existing: [], incoming: [], isFirstBaseline: false, ...partial });
}

function kinds(events: readonly { kind: string }[]): string[] {
  return events.map((event) => event.kind);
}

describe('diffRlItems（条目差异判定）', () => {
  it('首次完整读取建立基线：全部新建，不产生事件（不把历史推送成新增）', () => {
    const result = diff({
      isFirstBaseline: true,
      incoming: [incoming('A'), incoming('B')],
    });

    expect(result.creates.map((create) => create.identity.itemKey)).toEqual(['A', 'B']);
    expect(result.creates.flatMap((create) => create.events)).toEqual([]);
  });

  it('同样的条目换序再读一次：没有新事件', () => {
    const result = diff({
      existing: [existing({ itemKey: 'A' }), existing({ itemKey: 'B' })],
      incoming: [incoming('B'), incoming('A')],
    });

    expect(result.creates).toEqual([]);
    expect(result.updates.flatMap((update) => update.events)).toEqual([]);
    expect(result.misses).toEqual([]);
  });

  it('基线之后首次出现的条目记「新发现」', () => {
    const result = diff({
      existing: [existing({ itemKey: 'A' })],
      incoming: [incoming('A'), incoming('C')],
    });

    expect(result.creates).toHaveLength(1);
    expect(kinds(result.creates[0]?.events ?? [])).toEqual(['discovered']);
  });

  it('A 满员 → 可接 → 满员 → 可接：两次「现可参与」', () => {
    const firstOpen = diff({
      existing: [existing({ itemKey: 'A', state: 'full' })],
      incoming: [incoming('A', 'open')],
    });
    const fullAgain = diff({
      existing: [existing({ itemKey: 'A', state: 'open', changeSeq: 2 })],
      incoming: [incoming('A', 'full')],
    });
    const secondOpen = diff({
      existing: [existing({ itemKey: 'A', state: 'full', changeSeq: 3 })],
      incoming: [incoming('A', 'open')],
    });

    expect(kinds(firstOpen.updates[0]?.events ?? [])).toEqual(['now_open']);
    expect(kinds(fullAgain.updates[0]?.events ?? [])).toEqual(['state_changed']);
    expect(kinds(secondOpen.updates[0]?.events ?? [])).toEqual(['now_open']);
  });

  it.each<[string, string | null, string | null, string]>([
    ['明确关闭 → 开放', 'closed', 'open', 'reopened'],
    ['未开放 → 可接', 'upcoming', 'open', 'now_open'],
    ['资格受限 → 可接', 'restricted', 'open', 'now_open'],
    ['可接 → 已满', 'open', 'full', 'state_changed'],
    ['状态未知 → 可接（不能称现可参与）', 'unknown', 'open', 'state_changed'],
    ['状态读不到 → 可接', null, 'open', 'state_changed'],
    ['可接 → 明确关闭', 'open', 'closed', 'state_changed'],
  ])('状态变化 %s 记 %s', (_label, before, after, expected) => {
    const result = diff({
      existing: [existing({ itemKey: 'A', state: before })],
      incoming: [incoming('A', after)],
    });

    expect(kinds(result.updates[0]?.events ?? [])).toEqual([expected]);
  });

  it('完整读取中缺失一次记「本轮未见」，连续两次记「持续未见」，之后只计数不再记事件', () => {
    const once = diff({ existing: [existing({ itemKey: 'A' })], incoming: [] });
    const twice = diff({ existing: [existing({ itemKey: 'A', missStreak: 1 })], incoming: [] });
    const thrice = diff({ existing: [existing({ itemKey: 'A', missStreak: 2 })], incoming: [] });

    expect(once.misses).toMatchObject([{ missStreak: 1, events: [{ kind: 'not_seen' }] }]);
    expect(twice.misses).toMatchObject([{ missStreak: 2, events: [{ kind: 'still_not_seen' }] }]);
    expect(thrice.misses).toMatchObject([{ missStreak: 3, events: [] }]);
    // 缺失不改变状态、不产生状态事件：不推断下架
    expect(thrice.misses[0]?.events).toEqual([]);
  });

  it('缺失后再次出现记「再次出现」；若同时变为可接，再记「现可参与」', () => {
    const plain = diff({
      existing: [existing({ itemKey: 'A', missStreak: 2 })],
      incoming: [incoming('A')],
    });
    const becameOpen = diff({
      existing: [existing({ itemKey: 'A', missStreak: 1, state: 'full' })],
      incoming: [incoming('A', 'open')],
    });

    expect(plain.updates[0]?.events).toEqual([{ kind: 'reappeared', seq: 2 }]);
    expect(becameOpen.updates[0]?.events).toEqual([
      { kind: 'reappeared', seq: 2 },
      { kind: 'now_open', seq: 3 },
    ]);
  });

  it('截止时间提前单独提醒；推迟或从无到有不提醒', () => {
    const earlier = new Date('2026-12-27T18:00:00+08:00');
    const original = new Date('2026-12-28T18:00:00+08:00');
    const later = new Date('2026-12-29T18:00:00+08:00');

    const movedUp = diff({
      existing: [existing({ itemKey: 'A', deadline: original })],
      incoming: [incoming('A', 'open', earlier)],
    });
    const movedLater = diff({
      existing: [existing({ itemKey: 'A', deadline: original })],
      incoming: [incoming('A', 'open', later)],
    });
    const newlySet = diff({
      existing: [existing({ itemKey: 'A', deadline: null })],
      incoming: [incoming('A', 'open', earlier)],
    });

    expect(kinds(movedUp.updates[0]?.events ?? [])).toEqual(['deadline_moved_up']);
    expect(movedLater.updates[0]?.events).toEqual([]);
    expect(newlySet.updates[0]?.events).toEqual([]);
  });

  it('事件序号接在条目已有的变化序号之后连续递增（条目键 + 序号去重）', () => {
    const result = diff({
      existing: [existing({ itemKey: 'A', missStreak: 1, state: 'full', changeSeq: 7 })],
      incoming: [incoming('A', 'open')],
    });

    expect(result.updates[0]?.events).toEqual([
      { kind: 'reappeared', seq: 8 },
      { kind: 'now_open', seq: 9 },
    ]);
  });

  it('同一批次里两个条目落到同一个身份键：只建一个，并标记疑似重复', () => {
    const result = diff({
      incoming: [incoming('title:abc'), incoming('title:abc')],
    });

    expect(result.creates).toMatchObject([
      { identity: { itemKey: 'title:abc' }, suspectedDuplicate: true },
    ]);
  });

  it('疑似重复的标记对已存在的条目同样生效，且不产生事件', () => {
    const result = diff({
      existing: [existing({ itemKey: 'title:abc' })],
      incoming: [incoming('title:abc'), incoming('title:abc')],
    });

    expect(result.updates).toMatchObject([{ suspectedDuplicate: true, events: [] }]);
  });
});

describe('isAlertingEvent（哪些事件需要提醒）', () => {
  it.each([
    ['discovered', true],
    ['now_open', true],
    ['reopened', true],
    ['reappeared', true],
    ['deadline_moved_up', true],
    ['not_seen', false],
    ['still_not_seen', false],
    ['state_changed', false],
  ] as const)('%s → %s', (kind, expected) => {
    expect(isAlertingEvent(kind)).toBe(expected);
  });
});
