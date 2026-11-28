import { createHash, timingSafeEqual } from 'node:crypto';

// 07-api.md §2：签名 cookie 的内容为过期时间戳，14 天
export const SESSION_TTL_DAYS = 14;

export const SESSION_COOKIE_NAME = 'os_session';
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'order-scout';
export const API_PREFIX = '/api/v1';

export function createSessionValue(now: Date): string {
  const expiry = now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
  return new Date(expiry).toISOString();
}

export function isSessionValid(value: string, now: Date): boolean {
  const expiry = Date.parse(value);
  if (Number.isNaN(expiry)) return false;
  return expiry > now.getTime();
}

// 用 sha256 摘要做 timingSafeEqual，避免长度泄漏
export function passwordMatches(input: string, expected: string): boolean {
  const a = createHash('sha256').update(input).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}
