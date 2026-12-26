import fs from 'node:fs';
import path from 'node:path';

import { chromium, type BrowserContext } from 'playwright';

import { AppError } from '@os/core';
import type { RlBrowser } from '@os/shared';

import { isProfileInUseError, SOURCE_IN_USE } from './browser-manager';
import { createRateLimiter, type RateLimiterClock, type RateLimiterOptions } from './rate-limit';
import { createSafeContext, type SafeContext, type SafeContextAdapter } from './safe-context';

// 10-rl-monitor.md「实现方案」「平台清单」：RL 监测的浏览器入口。
// 复用 browser/ 的导航（SafeContext）、限速与登录保护；与订单采集的 BrowserManager 相比：
// - 配置目录按「站点 × 账号」隔离（普通标签页共享登录态，不能用来隔离账号）；
// - 使用本机安装的浏览器：Chrome，或平台要求的 Edge（文德数慧）。Edge 不可用时明确报错，
//   不回退到 Chrome 代查；
// - 不读取、不复制用户的默认浏览器配置；账号密码 / 验证码只在浏览器窗口里由本人输入。
// 用法约束：只操作本轮自己创建的页面；默认 UA、不注入任何脚本。

export const BROWSER_UNAVAILABLE = 'BROWSER_UNAVAILABLE';
export const RL_ACCOUNT_INVALID = 'RL_ACCOUNT_INVALID';

const PROFILE_DIR_MODE = 0o700;
// 本地账号别名同时用作配置目录名：不允许路径字符
const ACCOUNT_ALIAS_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const CHANNEL_BY_BROWSER: Readonly<Record<RlBrowser, 'chrome' | 'msedge'>> = {
  chrome: 'chrome',
  edge: 'msedge',
};
const LABEL_BY_BROWSER: Readonly<Record<RlBrowser, string>> = {
  chrome: 'Chrome',
  edge: 'Edge',
};

export type RlProfileHandle = Pick<BrowserContext, 'pages' | 'newPage' | 'close'>;

export type RlLauncher = (
  profileDir: string,
  options: { readonly headless: boolean; readonly channel: 'chrome' | 'msedge' },
) => Promise<RlProfileHandle>;

export interface RlBrowserManagerOptions {
  /** BROWSER_PROFILE_DIR（config.browserProfileDir）；RL 配置建在其下的 rl/<site>/<account> */
  readonly profileDir: string;
  /** 注入：时钟与 sleep（测试用假实现） */
  readonly clock?: Partial<RateLimiterClock>;
  /** 注入：启动器（测试用 Playwright 自带的 Chromium；默认用本机安装的浏览器） */
  readonly launch?: RlLauncher;
}

export interface RlWithContextOptions {
  readonly browser: RlBrowser;
  readonly headed: boolean;
  readonly rateLimit?: RateLimiterOptions;
}

export interface RlBrowserManager {
  /** 打开「站点 × 账号」专属的持久化配置，fn 结束后关闭。同一账号同时只能有一个。 */
  withAccount<T>(
    adapter: SafeContextAdapter & { readonly site: string },
    account: string,
    opts: RlWithContextOptions,
    fn: (ctx: SafeContext) => Promise<T>,
  ): Promise<T>;
}

const launchInstalledBrowser: RlLauncher = (profileDir, { headless, channel }) =>
  chromium.launchPersistentContext(profileDir, {
    channel,
    headless,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });

/** Playwright 自带的 Chromium（不带 channel）：给没有安装 Chrome / Edge 的环境跑测试用 */
export const launchBundledChromium: RlLauncher = (profileDir, { headless }) =>
  chromium.launchPersistentContext(profileDir, { headless, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });

interface Opened {
  readonly safe: SafeContext;
  readonly close: () => Promise<void>;
}

async function openProfile(
  adapter: SafeContextAdapter,
  profileDir: string,
  opts: RlWithContextOptions,
  launch: RlLauncher,
  clock: RateLimiterClock,
): Promise<Opened> {
  fs.mkdirSync(profileDir, { recursive: true, mode: PROFILE_DIR_MODE });
  let context: RlProfileHandle;
  try {
    context = await launch(profileDir, {
      headless: !opts.headed,
      channel: CHANNEL_BY_BROWSER[opts.browser],
    });
  } catch (error) {
    if (isProfileInUseError(error)) {
      throw new AppError(SOURCE_IN_USE, '该账号的浏览器配置正被使用，请稍后再试');
    }
    // 不带出配置目录路径与底层报错原文
    throw new AppError(
      BROWSER_UNAVAILABLE,
      `无法启动${LABEL_BY_BROWSER[opts.browser]}浏览器：请确认它已安装，且没有被其他程序占用`,
      { retryable: true },
    );
  }
  try {
    const [first] = context.pages();
    const page = first ?? (await context.newPage());
    return {
      safe: createSafeContext(page, adapter, createRateLimiter(clock, opts.rateLimit)),
      close: () => context.close(),
    };
  } catch (error) {
    await context.close().catch(() => undefined);
    throw error;
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createRlBrowserManager(options: RlBrowserManagerOptions): RlBrowserManager {
  const locks = new Set<string>();
  const injected = options.clock ?? {};
  const clock: RateLimiterClock = {
    now: injected.now ?? (() => Date.now()),
    random: injected.random ?? Math.random,
    sleep: injected.sleep ?? defaultSleep,
  };
  const launch = options.launch ?? launchInstalledBrowser;
  return {
    async withAccount(adapter, account, opts, fn) {
      if (!ACCOUNT_ALIAS_PATTERN.test(account)) {
        throw new AppError(
          RL_ACCOUNT_INVALID,
          '账号别名只能是 1–32 位小写字母、数字、下划线或连字符',
        );
      }
      const key = `${adapter.site}/${account}`;
      if (locks.has(key)) {
        throw new AppError(SOURCE_IN_USE, '该账号正在被检查，请稍后再试');
      }
      locks.add(key);
      const profileDir = path.join(options.profileDir, 'rl', adapter.site, account);
      try {
        const opened = await openProfile(adapter, profileDir, opts, launch, clock);
        try {
          return await fn(opened.safe);
        } finally {
          await opened.close();
        }
      } finally {
        locks.delete(key);
      }
    },
  };
}
