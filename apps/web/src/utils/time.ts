// 08-web.md §1：时间按 Asia/Shanghai 显示；列表用相对时间，悬停显示绝对时间
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const ABSOLUTE_AFTER_DAYS = 30;
const DASH = '—';

export function formatRelativeTime(date: Date | string | null, now: Date = new Date()): string {
  if (date === null) return DASH;
  const time = new Date(date).getTime();
  const diff = now.getTime() - time;
  if (diff < MINUTE_MS) return '刚刚';
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)} 分钟前`;
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)} 小时前`;
  const days = Math.floor(diff / DAY_MS);
  if (days < ABSOLUTE_AFTER_DAYS) return `${days} 天前`;
  return formatDateString(date);
}

function formatDateString(date: Date | string): string {
  return formatAbsoluteTime(date).slice(0, 'YYYY-MM-DD'.length);
}

function formatToParts(date: Date | string, withSeconds: boolean): string {
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' as const } : {}),
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date(date));
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  const seconds = withSeconds ? `:${get('second')}` : '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}${seconds}`;
}

export function formatAbsoluteTime(date: Date | string | null): string {
  if (date === null) return DASH;
  return formatToParts(date, false);
}

// 商机创建时间等需要精确到秒的场景（Asia/Shanghai）
export function formatFullTime(date: Date | string | null): string {
  if (date === null) return DASH;
  return formatToParts(date, true);
}

// 08-web.md §3.5/§3.6：耗时显示——秒以内"n 秒"，分钟以内"n 分 m 秒"，否则"n 小时 m 分"
export function formatDurationMs(durationMs: number | null): string {
  if (durationMs === null) return DASH;
  if (durationMs < 1000) return `${durationMs} 毫秒`;
  const totalSeconds = Math.round(durationMs / 1000);
  if (totalSeconds < 60) return `${totalSeconds} 秒`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes} 分 ${seconds} 秒`;
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分`;
}
