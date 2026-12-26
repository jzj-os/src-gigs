import type { RlEventKind } from '@os/shared';

import type { RlItemIdentity } from './item-key';

// 10-rl-monitor.md「数据与变化判定」：一次完整读取与已有条目的差异（纯函数，不碰数据库）。
// - 首次完整读取建立基线，不产生事件（不把历史推送成新增）
// - 之后首次出现 → discovered；满员/未开放/资格受限 → 可接 → now_open；
//   明确关闭 → 开放 → reopened；缺失后出现 → reappeared
// - 完整读取中缺失：第一次 not_seen，连续两次 still_not_seen，之后只计数；不推断下架
// - 截止时间提前 → deadline_moved_up；其余状态变化 → state_changed
// 事件用「条目键 + 递增序号」去重，同一项目第二次真实开放仍会各记一次。

export interface RlExistingItem {
  readonly id: string;
  readonly itemKey: string;
  readonly state: string | null;
  readonly deadline: Date | null;
  readonly missStreak: number;
  readonly changeSeq: number;
}

/** 参与身份与变化判定的条目字段（通知的 state / deadline 恒为 null） */
export interface RlIncomingData {
  readonly state: string | null;
  readonly deadline: Date | null;
}

export interface RlIncomingItem {
  readonly identity: RlItemIdentity;
  readonly data: RlIncomingData;
}

export interface RlEventDraft {
  readonly kind: RlEventKind;
  readonly seq: number;
}

export interface RlDiffInput {
  /** 该筛选范围下已有的全部条目（含此前未见的） */
  readonly existing: readonly RlExistingItem[];
  readonly incoming: readonly RlIncomingItem[];
  /** 该筛选范围的首次完整读取 */
  readonly isFirstBaseline: boolean;
}

interface RlCreate {
  readonly identity: RlItemIdentity;
  readonly suspectedDuplicate: boolean;
  readonly events: readonly RlEventDraft[];
}

interface RlUpdate {
  readonly existing: RlExistingItem;
  readonly suspectedDuplicate: boolean;
  readonly events: readonly RlEventDraft[];
}

export interface RlMiss {
  readonly existing: RlExistingItem;
  readonly missStreak: number;
  readonly events: readonly RlEventDraft[];
}

export interface RlDiff {
  readonly creates: readonly RlCreate[];
  readonly updates: readonly RlUpdate[];
  readonly misses: readonly RlMiss[];
}

type Match = RlCreate | RlUpdate;

// 需要提醒的事件；not_seen / still_not_seen / state_changed 只记历史
const ALERTING_KINDS: ReadonlySet<RlEventKind> = new Set<RlEventKind>([
  'discovered',
  'now_open',
  'reopened',
  'reappeared',
  'deadline_moved_up',
]);

// 连续未见达到这个次数记「持续未见」，再往后只累加计数
const STILL_NOT_SEEN_STREAK = 2;

const OPEN_STATE = 'open';
const REOPENED_FROM: ReadonlySet<string> = new Set(['closed']);
const NOW_OPEN_FROM: ReadonlySet<string> = new Set(['full', 'upcoming', 'restricted']);

export function isAlertingEvent(kind: RlEventKind): boolean {
  return ALERTING_KINDS.has(kind);
}

function stateEventKind(before: string | null, after: string | null): RlEventKind | null {
  if (before === after) return null;
  if (after === OPEN_STATE) {
    if (before !== null && REOPENED_FROM.has(before)) return 'reopened';
    if (before !== null && NOW_OPEN_FROM.has(before)) return 'now_open';
  }
  return 'state_changed';
}

function isEarlier(deadline: Date | null, previous: Date | null): boolean {
  return deadline !== null && previous !== null && deadline.getTime() < previous.getTime();
}

function changeEvents(existing: RlExistingItem, incoming: RlIncomingItem): RlEventDraft[] {
  const kinds: RlEventKind[] = [];
  if (existing.missStreak > 0) kinds.push('reappeared');
  const stateKind = stateEventKind(existing.state, incoming.data.state);
  if (stateKind !== null) kinds.push(stateKind);
  if (isEarlier(incoming.data.deadline, existing.deadline)) kinds.push('deadline_moved_up');
  return kinds.map((kind, index) => ({ kind, seq: existing.changeSeq + index + 1 }));
}

function missEvents(existing: RlExistingItem, streak: number): RlEventDraft[] {
  const kind =
    streak === 1 ? 'not_seen' : streak === STILL_NOT_SEEN_STREAK ? 'still_not_seen' : null;
  return kind === null ? [] : [{ kind, seq: existing.changeSeq + 1 }];
}

function buildMatch(
  input: RlDiffInput,
  existingByKey: ReadonlyMap<string, RlExistingItem>,
  item: RlIncomingItem,
): Match {
  const previous = existingByKey.get(item.identity.itemKey);
  if (previous === undefined) {
    return {
      identity: item.identity,
      suspectedDuplicate: false,
      events: input.isFirstBaseline ? [] : [{ kind: 'discovered', seq: 1 }],
    };
  }
  return {
    existing: previous,
    suspectedDuplicate: false,
    events: input.isFirstBaseline ? [] : changeEvents(previous, item),
  };
}

function isCreate(match: Match): match is RlCreate {
  return 'identity' in match;
}

export function diffRlItems(input: RlDiffInput): RlDiff {
  const existingByKey = new Map(input.existing.map((item) => [item.itemKey, item]));
  const matched = new Map<string, Match>();
  for (const item of input.incoming) {
    const first = matched.get(item.identity.itemKey);
    // 同一批次里落到同一身份键：没有稳定标识时无法区分，记为疑似重复，只保留第一个
    if (first !== undefined) {
      matched.set(item.identity.itemKey, { ...first, suspectedDuplicate: true });
      continue;
    }
    matched.set(item.identity.itemKey, buildMatch(input, existingByKey, item));
  }
  const matches = [...matched.values()];
  const present = new Set(matched.keys());
  return {
    creates: matches.filter(isCreate),
    updates: matches.filter((match): match is RlUpdate => !isCreate(match)),
    misses: input.existing
      .filter((item) => !present.has(item.itemKey))
      .map((item) => {
        const missStreak = item.missStreak + 1;
        return { existing: item, missStreak, events: missEvents(item, missStreak) };
      }),
  };
}
