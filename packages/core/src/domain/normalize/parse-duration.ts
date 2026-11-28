// 03-domain.md §2：工期解析。`7天`、`2周`、`1个月`（=30 天）→ 天数。
const DAY_IN_UNITS: Record<string, number> = {
  天: 1,
  日: 1,
  周: 7,
  星期: 7,
  个月: 30,
  月: 30,
};

const DURATION_PATTERN = /(\d+)\s*(个月|周|星期|月|天|日)/;

export function parseDuration(text: string): number | null {
  const match = DURATION_PATTERN.exec(text);
  if (match === null) return null;
  const count = Number.parseInt(match[1] ?? '', 10);
  if (!Number.isFinite(count)) return null;
  const unit = match[2];
  if (unit === undefined) return null;
  const days = DAY_IN_UNITS[unit];
  return days === undefined ? null : count * days;
}
