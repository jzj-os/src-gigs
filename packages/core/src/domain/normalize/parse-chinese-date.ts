// 03-domain.md §2：中文日期解析。
// `2026-11-28`、`11-28`（补年份，晚于 now 则取上一年）、`3天前`、
// `昨天 14:00`、`刚刚` → Date（Asia/Shanghai）。
// 无法解析时返回 null（设计未明确，采用 null 表示不可解析）。

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

const MONTH_DAY_PATTERN = /^(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/;
const FULL_DATE_PATTERN = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/;
const DAYS_AGO_PATTERN = /^(\d+)\s*天前$/;
const YESTERDAY_TIME_PATTERN = /^昨天\s*(\d{1,2}):(\d{2})$/;

interface ShanghaiWallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

function shanghaiWallClock(date: Date): ShanghaiWallClock {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string): number => {
    const value = parts.find((part) => part.type === type)?.value ?? '0';
    return Number.parseInt(value, 10);
  };
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
  };
}

// 按上海墙钟时间构造 UTC 时间点
function atShanghai(year: number, month: number, day: number, hour: number, minute: number): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - SHANGHAI_OFFSET_MS);
}

function parseAbsolute(text: string, now: Date): Date | null {
  const monthDay = MONTH_DAY_PATTERN.exec(text);
  if (monthDay !== null) {
    const wall = shanghaiWallClock(now);
    const month = Number.parseInt(monthDay[1] ?? '', 10);
    const day = Number.parseInt(monthDay[2] ?? '', 10);
    const hour = monthDay[3] === undefined ? 0 : Number.parseInt(monthDay[3], 10);
    const minute = monthDay[4] === undefined ? 0 : Number.parseInt(monthDay[4], 10);
    const candidate = atShanghai(wall.year, month, day, hour, minute);
    // 补当前年份晚于 now → 是上一年的同月日
    return candidate.getTime() > now.getTime()
      ? atShanghai(wall.year - 1, month, day, hour, minute)
      : candidate;
  }
  const full = FULL_DATE_PATTERN.exec(text);
  if (full !== null) {
    const year = Number.parseInt(full[1] ?? '', 10);
    const month = Number.parseInt(full[2] ?? '', 10);
    const day = Number.parseInt(full[3] ?? '', 10);
    const hour = full[4] === undefined ? 0 : Number.parseInt(full[4], 10);
    const minute = full[5] === undefined ? 0 : Number.parseInt(full[5], 10);
    return atShanghai(year, month, day, hour, minute);
  }
  return null;
}

export function parseChineseDate(text: string, now: Date): Date | null {
  const trimmed = text.trim();
  if (trimmed === '刚刚') return now;
  const daysAgo = DAYS_AGO_PATTERN.exec(trimmed);
  if (daysAgo !== null) {
    const days = Number.parseInt(daysAgo[1] ?? '', 10);
    return Number.isFinite(days) ? new Date(now.getTime() - days * 24 * 60 * 60 * 1000) : null;
  }
  const yesterday = YESTERDAY_TIME_PATTERN.exec(trimmed);
  if (yesterday !== null) {
    const dayMs = 24 * 60 * 60 * 1000;
    const yesterdayWall = shanghaiWallClock(new Date(now.getTime() - dayMs));
    const hour = Number.parseInt(yesterday[1] ?? '', 10);
    const minute = Number.parseInt(yesterday[2] ?? '', 10);
    return atShanghai(yesterdayWall.year, yesterdayWall.month, yesterdayWall.day, hour, minute);
  }
  return parseAbsolute(trimmed, now);
}
