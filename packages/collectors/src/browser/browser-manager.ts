import fs from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright';

import { AppError } from '@os/core';

import { getAdapter } from '../adapters';
import type { SourceAdapter } from '../types';
import { createSafeContext, type SafeContext } from './safe-context';
import { createRawCdpBrowser } from './raw-cdp-page';
import {
  createRateLimiter,
  type RateLimiter,
  type RateLimiterClock,
  type RateLimiterOptions,
} from './rate-limit';

// 06-collector.md §2：持久化上下文。每个来源一个 profile
// （BROWSER_PROFILE_DIR/<sourceCode>，权限 0700），locale zh-CN、
// timezoneId Asia/Shanghai，默认 UA、不注入任何脚本。
// 同来源进程内互斥；profile 被其他进程占用时抛可读错误。
// 设计扩展（boss_zhipin，2026-12-03）：WithContextOptions.cdpEndpoint
// 有值时不启动本地浏览器，改用裸 CDP 搭车用户手动启动的调试浏览器
// （不创建 profile、不关不重启外部浏览器进程）。
export const SOURCE_IN_USE = 'SOURCE_IN_USE';
export const ADAPTER_NOT_FOUND = 'ADAPTER_NOT_FOUND';

export interface BrowserManagerOptions {
  /** BROWSER_PROFILE_DIR（config.browserProfileDir） */
  readonly profileDir: string;
  /** 注入：时钟、随机数、sleep（测试用假实现） */
  readonly clock?: Partial<RateLimiterClock>;
  readonly random?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface WithContextOptions {
  readonly headed: boolean;
  /** 限速选项：来源 config 的 minIntervalMs / maxPagesPerRun */
  readonly rateLimit?: RateLimiterOptions;
  /** CDP 搭车模式：已运行调试浏览器的调试端点（如 http://127.0.0.1:9222） */
  readonly cdpEndpoint?: string;
}

export interface BrowserManager {
  withContext<T>(
    sourceCode: string,
    opts: WithContextOptions,
    fn: (ctx: SafeContext) => Promise<T>,
  ): Promise<T>;
}

const PROFILE_DIR_MODE = 0o700;

interface OpenContext {
  readonly safe: SafeContext;
  readonly close: () => Promise<void>;
}

async function openContext(
  dir: string,
  opts: WithContextOptions,
  sourceCode: string,
  clock: RateLimiterClock,
): Promise<OpenContext> {
  const adapter = getAdapter(sourceCode);
  if (adapter === null) {
    throw new AppError(ADAPTER_NOT_FOUND, `来源没有可用的采集适配器：${sourceCode}`);
  }
  const limiter = createRateLimiter(clock, opts.rateLimit);
  if (opts.cdpEndpoint !== undefined) {
    return openCdpContext(opts.cdpEndpoint, adapter, limiter);
  }
  fs.mkdirSync(dir, { recursive: true, mode: PROFILE_DIR_MODE });
  try {
    const browserContext = await chromium.launchPersistentContext(dir, {
      headless: !opts.headed,
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
    });
    const [first] = await browserContext.pages();
    const page = first ?? (await browserContext.newPage());
    return {
      safe: createSafeContext(page, adapter, limiter),
      close: () => browserContext.close(),
    };
  } catch (error) {
    if (isProfileInUseError(error)) {
      throw new AppError(SOURCE_IN_USE, '该来源正在被使用，请稍后再试', { retryable: false });
    }
    throw error;
  }
}

// CDP 搭车模式（2026-12-03 真机验证结论）：Playwright 的 connectOverCDP
// 会对每个页面启用 Runtime 域，zhipin 客户端 JS 检测到后把页面跳到
// about:blank，采集无法进行。改用裸 CDP WebSocket（只启用 Page 域），
// 行为已用真机验证：列表加载、点击卡片、读 _jobInfo 均正常。
async function openCdpContext(
  endpoint: string,
  adapter: SourceAdapter,
  limiter: RateLimiter,
): Promise<OpenContext> {
  const raw = createRawCdpBrowser(endpoint);
  try {
    const page = await raw.newPage();
    return {
      safe: createSafeContext(page, adapter, limiter),
      close: () => raw.close(),
    };
  } catch (error) {
    await raw.close().catch(() => undefined);
    throw error;
  }
}

export function createBrowserManager(options: BrowserManagerOptions): BrowserManager {
  const locks = new Map<string, boolean>();
  const injections = options.clock ?? {};
  const clock: RateLimiterClock = {
    now: injections.now ?? (() => Date.now()),
    random: injections.random ?? options.random ?? Math.random,
    sleep: injections.sleep ?? options.sleep ?? defaultSleep,
  };
  return {
    async withContext(sourceCode, opts, fn) {
      if (locks.get(sourceCode) === true) {
        throw new AppError(SOURCE_IN_USE, '该来源正在被使用，请稍后再试', { retryable: false });
      }
      locks.set(sourceCode, true);
      let context: OpenContext | null = null;
      try {
        context = await openContext(
          dirFor(options.profileDir, sourceCode),
          opts,
          sourceCode,
          clock,
        );
        return await fn(context.safe);
      } finally {
        locks.delete(sourceCode);
        await context?.close();
      }
    },
  };
}

function dirFor(profileDir: string, sourceCode: string): string {
  return path.join(profileDir, sourceCode);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isProfileInUseError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /singleton|profile.*use|already in use|is in use/i.test(error.message);
}
