import { AppError } from '@os/core';

// 06-collector.md §2.3：每次导航后执行的安全检测。
// 判定顺序与表格一致：403/429 → 5xx → 验证页 → 登录页 → 非预期域名。
export const ACCESS_RESTRICTED = 'ACCESS_RESTRICTED';
export const SOURCE_UNAVAILABLE = 'SOURCE_UNAVAILABLE';
export const CHALLENGE_DETECTED = 'CHALLENGE_DETECTED';
export const SESSION_EXPIRED = 'SESSION_EXPIRED';
export const UNEXPECTED_REDIRECT = 'UNEXPECTED_REDIRECT';

export const CHALLENGE_KEYWORDS = [
  '验证码',
  '安全验证',
  '滑动验证',
  '访问过于频繁',
  '异常访问',
] as const;

export interface GuardInput {
  readonly httpStatus: number;
  readonly finalUrl: string;
  readonly bodyText: string;
  /** Adapter 的 challengeSelectors 在页面中命中的第一个选择器，未命中为 null */
  readonly challengeSelectorHit: string | null;
  readonly allowedHosts: readonly string[];
  readonly loginUrlPattern: RegExp;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function evaluateGuards(input: GuardInput): void {
  const { httpStatus, finalUrl, bodyText, challengeSelectorHit, allowedHosts, loginUrlPattern } =
    input;

  if (httpStatus === 403 || httpStatus === 429) {
    throw new AppError(ACCESS_RESTRICTED, `访问受限（HTTP ${httpStatus}）`, { retryable: false });
  }
  if (httpStatus >= 500) {
    throw new AppError(SOURCE_UNAVAILABLE, `来源暂时不可用（HTTP ${httpStatus}）`, {
      retryable: true,
    });
  }
  const keyword = CHALLENGE_KEYWORDS.find((k) => bodyText.includes(k));
  if (keyword !== undefined || challengeSelectorHit !== null) {
    throw new AppError(CHALLENGE_DETECTED, '检测到验证页面，已停止采集', { retryable: false });
  }
  if (loginUrlPattern.test(finalUrl)) {
    throw new AppError(SESSION_EXPIRED, '登录已失效', { retryable: false });
  }
  const host = hostOf(finalUrl);
  if (!allowedHosts.includes(host)) {
    throw new AppError(UNEXPECTED_REDIRECT, `跳转到非预期域名：${host}`, { retryable: false });
  }
}
