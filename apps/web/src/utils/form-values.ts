// 表单值 ↔ API 值转换（审查修复：浮点精度与时区）
export function yuanToCents(input: string): number | null {
  const value = Number(input);
  if (input === '' || Number.isNaN(value) || !Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

// UTC ISO → datetime-local 输入值（本地时区）
export function isoToLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// datetime-local 输入值（本地时区）→ UTC ISO；空或非法返回 null
export function localInputToIso(input: string): string | null {
  if (input === '') return null;
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}
