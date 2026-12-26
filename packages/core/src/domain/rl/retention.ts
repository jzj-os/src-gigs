import type { Db } from '../../db/client';

// 10-rl-monitor.md「数据边界」的数据保留：运行日志（检查记录）保留 14 天，
// 变化事件保留 90 天（其待发送提醒随事件删除）；最近完整快照（条目、栏目状态）
// 与去重索引保留至用户清除，不受保留期影响。由 maintenance daily 调用。

export const RL_CHECK_LOG_RETENTION_DAYS = 14;
export const RL_EVENT_RETENTION_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RlRetentionResult {
  readonly checksDeleted: number;
  readonly eventsDeleted: number;
}

export async function applyRlRetention(
  db: Db,
  input: { readonly now: Date },
): Promise<RlRetentionResult> {
  const daysAgo = (days: number): Date => new Date(input.now.getTime() - days * DAY_MS);
  const checks = await db.rlCheck.deleteMany({
    where: { createdAt: { lt: daysAgo(RL_CHECK_LOG_RETENTION_DAYS) } },
  });
  const events = await db.rlEvent.deleteMany({
    where: { at: { lt: daysAgo(RL_EVENT_RETENTION_DAYS) } },
  });
  return { checksDeleted: checks.count, eventsDeleted: events.count };
}
