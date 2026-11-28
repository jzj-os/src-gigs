import { describe, expect, it } from 'vitest';

import { AppError } from '@os/core';

import { MIN_INTERVAL_FLOOR_MS, createRateLimiter, type RateLimiterClock } from './rate-limit';

// AGENTS.md §2.1：时钟、随机数、sleep 全部参数注入，单元测试用假实现。
interface FakeClock extends RateLimiterClock {
  now: () => number;
  random: () => number;
  elapsed: () => number;
  sleeps: number[];
}

function fakeClock(): FakeClock {
  let t = 0;
  const sleeps: number[] = [];
  return {
    now: () => t,
    random: () => 0,
    sleep: async (ms) => {
      sleeps.push(ms);
      t += ms;
    },
    elapsed: () => t,
    sleeps,
  };
}

describe('限速器（06 §2.2）', () => {
  it('首次导航不等待', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter(clock);

    await limiter.beforeNavigation();

    expect(clock.sleeps).toEqual([]);
  });

  it('间隔不足时等待剩余间隔加随机抖动', async () => {
    const clock = fakeClock();
    clock.random = () => 0.5; // 抖动 = 0.5 * 4000 = 2000
    const limiter = createRateLimiter(clock, { minIntervalMs: 8000 });

    await limiter.beforeNavigation();
    clock.now = () => 1000; // 距上次导航仅 1000ms
    await limiter.beforeNavigation();

    expect(clock.sleeps).toEqual([8000 - 1000 + 2000]);
  });

  it('已超过最小间隔时只等待抖动', async () => {
    const clock = fakeClock();
    clock.random = () => 0.25; // 抖动 = 1000
    const limiter = createRateLimiter(clock, { minIntervalMs: 8000 });

    await limiter.beforeNavigation();
    clock.now = () => 60_000;
    await limiter.beforeNavigation();

    expect(clock.sleeps).toEqual([1000]);
  });

  it('随机抖动在 0 到 jitterMaxMs 之间取整', async () => {
    const clock = fakeClock();
    clock.random = () => 0.9999; // 抖动 = 3999（向下取整）
    const limiter = createRateLimiter(clock, { minIntervalMs: 8000 });

    await limiter.beforeNavigation();
    clock.now = () => 60_000;
    await limiter.beforeNavigation();

    expect(clock.sleeps[0]).toBe(3999);
  });

  it('minIntervalMs 低于下限时钳到 3000', async () => {
    const clock = fakeClock();
    clock.random = () => 0;
    const limiter = createRateLimiter(clock, { minIntervalMs: 100 });

    await limiter.beforeNavigation();
    clock.now = () => 10; // 距上次 10ms，远小于 3000
    await limiter.beforeNavigation();

    expect(clock.sleeps[0]).toBe(MIN_INTERVAL_FLOOR_MS - 10);
  });

  it('间隔从上次导航完成时刻起算，连续导航每次都等待完整间隔', async () => {
    const clock = fakeClock();
    clock.random = () => 0;
    const limiter = createRateLimiter(clock, { minIntervalMs: 8000 });

    await limiter.beforeNavigation();
    await limiter.beforeNavigation();
    await limiter.beforeNavigation();

    // sleep 推进假时钟：等待结束后才记为"导航完成"，下次间隔重新计满
    expect(clock.sleeps).toEqual([8000, 8000]);
    expect(clock.elapsed()).toBe(16_000);
  });

  it('同一限速器内导航次数达到 maxPagesPerRun 后抛 PAGE_LIMIT_REACHED', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter(clock, { maxPagesPerRun: 2 });

    await limiter.beforeNavigation();
    await limiter.beforeNavigation();
    await expect(limiter.beforeNavigation()).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'PAGE_LIMIT_REACHED',
    );
  });

  it('达到上限抛出的错误不可重试', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter(clock, { maxPagesPerRun: 1 });

    await limiter.beforeNavigation();
    let caught: unknown;
    try {
      await limiter.beforeNavigation();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).retryable).toBe(false);
  });

  it('不传选项时使用默认值（间隔 8000、单次上限 30）', async () => {
    const clock = fakeClock();
    clock.random = () => 0;
    const limiter = createRateLimiter(clock);

    await limiter.beforeNavigation();
    clock.now = () => 7999;
    await limiter.beforeNavigation();
    expect(clock.sleeps[0]).toBe(1);

    for (let i = 2; i < 30; i += 1) {
      await limiter.beforeNavigation();
    }
    await expect(limiter.beforeNavigation()).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'PAGE_LIMIT_REACHED',
    );
  });
});
