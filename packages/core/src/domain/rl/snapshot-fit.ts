import type { RlEvent, RlSnapshot } from '@os/shared';

import { AppError } from '../../errors';
import { RL_MAX_SNAPSHOT_BYTES } from './snapshot-source';

// 导出体积上限与读取端（只读 MCP）是同一个常量：写出一份读取端读不了的文件，
// 等于把上一次还能读的快照换成了坏文件。超限时裁掉最早的事件，栏目与当前列表不动。

const JSON_INDENT = 2;
// 每轮裁掉最早的一批事件（约 5%，至少 1 条），避免逐条重试
const TRIM_FRACTION = 0.05;

export interface RlFitResult {
  readonly snapshot: RlSnapshot;
  readonly payload: string;
  readonly droppedEvents: number;
}

export function serializeRlSnapshot(snapshot: RlSnapshot): string {
  return JSON.stringify(snapshot, null, JSON_INDENT);
}

function timeOf(event: RlEvent): number {
  return new Date(event.at).getTime();
}

/** 裁掉最早的一批，并连同与最后一条被裁事件同刻的整组——保证留下的历史从某一同刻开始且完整 */
function dropOldestSlice(events: readonly RlEvent[]): RlEvent[] {
  const count = Math.max(1, Math.floor(events.length * TRIM_FRACTION));
  const lastDropped = events[count - 1];
  if (lastDropped === undefined) return [];
  const cutoff = timeOf(lastDropped);
  return events.filter((event) => timeOf(event) > cutoff);
}

function withEvents(snapshot: RlSnapshot, events: readonly RlEvent[]): RlSnapshot {
  if (events.length === snapshot.events.length) return snapshot;
  const earliest = events[0];
  // 历史被裁剪后起点如实后移；一条不剩时等于没有历史
  return {
    ...snapshot,
    events: [...events],
    historyFrom: earliest === undefined ? snapshot.generatedAt : earliest.at,
  };
}

export function fitRlSnapshot(
  snapshot: RlSnapshot,
  maxBytes: number = RL_MAX_SNAPSHOT_BYTES,
): RlFitResult {
  const ascending = [...snapshot.events].sort((a, b) => timeOf(a) - timeOf(b));
  let events: readonly RlEvent[] = ascending;
  for (;;) {
    const candidate = withEvents(snapshot, events);
    const payload = serializeRlSnapshot(candidate);
    const bytes = Buffer.byteLength(payload, 'utf8');
    if (bytes <= maxBytes) {
      return {
        snapshot: candidate,
        payload,
        droppedEvents: ascending.length - events.length,
      };
    }
    if (events.length === 0) {
      throw new AppError(
        'RL_SNAPSHOT_TOO_LARGE',
        `快照 ${bytes} 字节，超过上限 ${maxBytes}，且没有可裁剪的事件`,
        { details: { bytes, maxBytes } },
      );
    }
    events = dropOldestSlice(events);
  }
}
