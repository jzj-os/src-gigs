// RL 监测的业务时区是 Asia/Shanghai：changes 默认窗口取当日零点，快照导出最近 7 天事件。
// 上海自 1991 年起无夏令时，固定 UTC+8，可用固定偏移计算（与 db/dashboard.ts 的
// startOfChinaDay 同一算法；放在 shared 是因为 MCP 与 CLI 也要用，不能依赖 core）。

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 快照保留最近 7 个自然日的事件：当日 + 前 6 天 */
const HISTORY_DAYS_BEFORE_TODAY = 6;

/** 某时刻所在上海自然日的零点 */
export function shanghaiDayStart(date: Date): Date {
  const shifted = date.getTime() + SHANGHAI_OFFSET_MS;
  return new Date(Math.floor(shifted / DAY_MS) * DAY_MS - SHANGHAI_OFFSET_MS);
}

/** 事件导出窗口的起点：上海 6 天前的零点（即快照的 historyFrom） */
export function shanghaiHistoryFrom(now: Date): Date {
  return new Date(shanghaiDayStart(now).getTime() - HISTORY_DAYS_BEFORE_TODAY * DAY_MS);
}

/** 以 +08:00 偏移输出秒级 ISO 时间，如 2026-12-26T14:30:00+08:00 */
export function shanghaiIso(date: Date): string {
  const shifted = new Date(date.getTime() + SHANGHAI_OFFSET_MS);
  const pad = (value: number): string => String(value).padStart(2, '0');
  const day = [
    shifted.getUTCFullYear(),
    pad(shifted.getUTCMonth() + 1),
    pad(shifted.getUTCDate()),
  ].join('-');
  const time = [
    pad(shifted.getUTCHours()),
    pad(shifted.getUTCMinutes()),
    pad(shifted.getUTCSeconds()),
  ].join(':');
  return `${day}T${time}+08:00`;
}
