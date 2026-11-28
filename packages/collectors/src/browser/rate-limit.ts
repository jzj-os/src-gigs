import { AppError } from '@os/core';

// 06-collector.md §2.2：按来源独立限速。两次导航至少间隔 minIntervalMs
// （默认 8000，最小 3000），另加 0–4000ms 随机；单次任务最多导航
// maxPagesPerRun 次（默认 30），达到上限后正常结束，不算失败。
export const DEFAULT_MIN_INTERVAL_MS = 8000;
export const MIN_INTERVAL_FLOOR_MS = 3000;
export const DEFAULT_JITTER_MAX_MS = 4000;
export const DEFAULT_MAX_PAGES_PER_RUN = 30;

export const PAGE_LIMIT_REACHED = 'PAGE_LIMIT_REACHED';

/** 时钟与随机数注入：单元测试用假实现（AGENTS.md §2.1） */
export interface RateLimiterClock {
  readonly now: () => number;
  readonly random: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}

export interface RateLimiterOptions {
  readonly minIntervalMs?: number;
  readonly maxPagesPerRun?: number;
  readonly jitterMaxMs?: number;
}

export interface RateLimiter {
  /** 每次导航前调用：必要时等待，超过单次上限时抛 PAGE_LIMIT_REACHED */
  beforeNavigation(): Promise<void>;
}

export function createRateLimiter(
  clock: RateLimiterClock,
  options: RateLimiterOptions = {},
): RateLimiter {
  const minIntervalMs = Math.max(
    options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS,
    MIN_INTERVAL_FLOOR_MS,
  );
  const maxPagesPerRun = options.maxPagesPerRun ?? DEFAULT_MAX_PAGES_PER_RUN;
  const jitterMaxMs = options.jitterMaxMs ?? DEFAULT_JITTER_MAX_MS;

  let navigations = 0;
  let lastNavigatedAt: number | null = null;

  return {
    async beforeNavigation(): Promise<void> {
      if (navigations >= maxPagesPerRun) {
        throw new AppError(PAGE_LIMIT_REACHED, '已达单次任务导航上限', { retryable: false });
      }
      if (lastNavigatedAt !== null) {
        const sinceLast = clock.now() - lastNavigatedAt;
        const jitter = Math.floor(clock.random() * jitterMaxMs);
        const wait = Math.max(minIntervalMs - sinceLast, 0) + jitter;
        if (wait > 0) await clock.sleep(wait);
      }
      navigations += 1;
      lastNavigatedAt = clock.now();
    },
  };
}
