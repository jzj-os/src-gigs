// 08-web.md §1：金额分转元，千分位，¥12,000；区间 ¥5,000–10,000
const UNKNOWN_LABEL = '未知';
const YUAN_PER_CENT = 100;

function formatYuan(cents: number): string {
  const yuan = cents / YUAN_PER_CENT;
  const hasCents = cents % YUAN_PER_CENT !== 0;
  return yuan.toLocaleString('zh-CN', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

export function formatMoney(
  cents: number | null | undefined,
  fallback: string = UNKNOWN_LABEL,
): string {
  if (cents === null || cents === undefined) return fallback;
  return `¥${formatYuan(cents)}`;
}

export function formatMoneyRange(
  minCents: number | null | undefined,
  maxCents: number | null | undefined,
  fallbackText?: string | null,
): string {
  if (minCents !== null && minCents !== undefined && maxCents !== null && maxCents !== undefined) {
    return `¥${formatYuan(minCents)}–${formatYuan(maxCents)}`;
  }
  if (minCents !== null && minCents !== undefined) {
    return `¥${formatYuan(minCents)} 起`;
  }
  if (maxCents !== null && maxCents !== undefined) {
    return `≤ ¥${formatYuan(maxCents)}`;
  }
  return fallbackText?.trim() !== '' && fallbackText != null && fallbackText !== undefined
    ? fallbackText
    : UNKNOWN_LABEL;
}

// 08-web.md §3.8：转化率等比值显示为一位小数的百分比
export function formatRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined) return '—';
  return `${(rate * 100).toFixed(1)}%`;
}
