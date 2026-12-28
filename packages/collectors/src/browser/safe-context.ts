import { AppError } from '@os/core';

import type { CollectPage } from './collect-page';
import { SOURCE_UNAVAILABLE, UNEXPECTED_REDIRECT, evaluateGuards, hostOf } from './guards';
import type { RateLimiter } from './rate-limit';

// 06-collector.md §2.1：Adapter 只能通过 SafeContext 有限接口访问页面。
// fetchHtml = 域名白名单检查 → 等待限速 → goto → §2.3 安全检测。
// 只返回 {url, html}；Adapter 的解析全部基于 HTML 字符串，在线采集和
// Fixture 测试共用同一套解析代码。
/** SafeContext 需要的适配器能力子集：订单 Adapter（SourceAdapter）与 RL 站点适配器都满足 */
export interface SafeContextAdapter {
  readonly allowedHosts: readonly string[];
  readonly loginUrlPattern: RegExp;
  readonly challengeSelectors: readonly string[];
  readonly readySelector?: string;
  readonly afterListReady?: (page: CollectPage) => Promise<void>;
  readonly scrollForFullList?: boolean;
  readonly trustedClicks?: boolean;
}

export interface SafeContextFetchOptions {
  readonly scrollToBottom?: boolean;
  /** 跳过 §2.3 安全检测（仅 source:login 打开登录页时使用） */
  readonly skipGuards?: boolean;
}

// 设计扩展（boss_zhipin，2026-12-03）：页面交互原语。当前页面的域名
// 已由 fetchHtml 的白名单与安全检测校验，交互方法只对已校验的页面生效。
export interface SafeContext {
  fetchHtml(url: string, opts?: SafeContextFetchOptions): Promise<{ url: string; html: string }>;
  /** 点击当前页面的元素（受限速与导航预算约束）；失败抛可重试 SOURCE_UNAVAILABLE */
  clickInPage(selector: string): Promise<void>;
  /** 等待选择器在当前页面出现；超时抛可重试 SOURCE_UNAVAILABLE */
  waitForSelectorInPage(selector: string, timeoutMs?: number): Promise<void>;
  /**
   * 等待页面状态满足条件（如 window._jobInfo 的 encryptId 匹配目标条目），
   * 轮询间隔约 100ms，超时抛可重试 SOURCE_UNAVAILABLE。
   * check 在页面上下文执行：不能引用 Node 侧闭包变量，需要的值通过
   * arg 传入（会被序列化）；连续采集多条时必须按条目匹配状态，
   * 避免读到上一条的残留面板数据。
   */
  waitForPageState<T, A>(check: (arg: A) => T | null, arg: A, timeoutMs?: number): Promise<T>;
  /** 在当前页面上下文执行只读求值（读取 window 状态等） */
  evalInPage<T>(fn: () => T): Promise<T>;
  /** 等待一段时间（页面跳转等异步动作的缓冲） */
  waitForTimeout(ms: number): Promise<void>;
  /**
   * 等待页面上的客户端跳转结束（如前端路由守卫在会话接口返回后跳登录页）：
   * 地址连续 stableMs 不变即认为稳定，最多等 maxMs。只读，不导航、不计入限速。
   */
  awaitSettled(options?: { readonly stableMs?: number; readonly maxMs?: number }): Promise<{
    url: string;
    html: string;
  }>;
  /**
   * 读取当前页面的地址与内容，不导航、不刷新、不计入限速。
   * 用于等页面上的前端脚本把内容渲染出来之后再读。
   */
  readContent(): Promise<{ url: string; html: string }>;
  /**
   * 等页面不再是登录页：地址离开 urlPattern，且（给出 htmlPattern 时）页面内容不再命中。
   * 用于本人完成登录后页面自行跳转或切换。只读取地址与内容，不导航、不刷新——
   * 本人正在这个页面上操作。返回 'left' 或 'timeout'。
   */
  waitForLoginToClear(
    login: { readonly urlPattern: RegExp; readonly htmlPattern?: RegExp },
    options?: { readonly timeoutMs?: number; readonly pollMs?: number },
  ): Promise<'left' | 'timeout'>;
}

const NAVIGATION_TIMEOUT_MS = 60_000;
const SCROLL_SETTLE_MS = 800;
const CLICK_TIMEOUT_MS = 15_000;
const DEFAULT_WAIT_TIMEOUT_MS = 10_000;
const READY_SELECTOR_TIMEOUT_MS = 15_000;
const SETTLE_STABLE_MS = 1500;
const SETTLE_MAX_MS = 10_000;
const SETTLE_POLL_MS = 250;
const URL_LEAVE_TIMEOUT_MS = 10 * 60 * 1000;
const URL_LEAVE_POLL_MS = 1000;
const STATE_POLL_INTERVAL_MS = 100;
// scrollForFullList：单轮滚动后的稳定判定轮数与轮数上限（zhipin 实测
// 每轮 +15 条；用户要求默认滚动 5 页 ≈ 75 条/入口，2026-12-03）
const SCROLL_SETTLE_ROUNDS = 2;
const SCROLL_MAX_ROUNDS = 5;

export function createSafeContext(
  page: CollectPage,
  adapter: SafeContextAdapter,
  limiter: RateLimiter,
): SafeContext {
  return {
    async fetchHtml(url, opts = {}) {
      if (!adapter.allowedHosts.includes(hostOf(url))) {
        throw new AppError(UNEXPECTED_REDIRECT, `目标域名不在白名单：${hostOf(url)}`, {
          retryable: false,
        });
      }
      await limiter.beforeNavigation();
      let response;
      try {
        response = await page.goto(url, { waitUntil: 'load', timeout: NAVIGATION_TIMEOUT_MS });
      } catch (error) {
        throw new AppError(SOURCE_UNAVAILABLE, `导航失败：${describeNavError(error)}`, {
          retryable: true,
        });
      }
      const finalUrl = page.url();
      const status = response?.status() ?? 200;
      if (opts.skipGuards === true) {
        return { url: finalUrl, html: await page.content() };
      }
      const selectorHit = await findChallengeSelector(page, adapter);
      const bodyText = await page.evaluate(() => document.body?.textContent ?? '');
      evaluateGuards({
        httpStatus: status,
        finalUrl: finalUrl,
        bodyText,
        challengeSelectorHit: selectorHit,
        allowedHosts: adapter.allowedHosts,
        loginUrlPattern: adapter.loginUrlPattern,
      });
      await waitReadySelector(page, adapter);
      if (adapter.afterListReady !== undefined) {
        await adapter.afterListReady(page);
      }
      if (opts.scrollToBottom === true) {
        await scrollPage(page);
      }
      if (adapter.scrollForFullList === true) {
        await scrollUntilSettled(page);
      }
      return { url: finalUrl, html: await page.content() };
    },
    async clickInPage(selector) {
      // 点击计入限速与单次任务预算（与导航同账），避免交互式采集绕过风控节奏
      await limiter.beforeNavigation();
      try {
        await page.click(selector, {
          timeout: CLICK_TIMEOUT_MS,
          // boss_zhipin 等真实平台只响应受信任事件且元素是开关式（toggle），
          // 合成兜底会把开关切回；见 SourceAdapter.trustedClicks 注释
          trustedOnly: adapter.trustedClicks === true,
        });
      } catch (error) {
        throw new AppError(SOURCE_UNAVAILABLE, `页面元素点击失败：${describeNavError(error)}`, {
          retryable: true,
        });
      }
    },
    async waitForSelectorInPage(selector, timeoutMs = DEFAULT_WAIT_TIMEOUT_MS) {
      try {
        await page.waitForSelector(selector, { state: 'visible', timeout: timeoutMs });
      } catch (error) {
        throw new AppError(SOURCE_UNAVAILABLE, `等待页面元素超时：${describeNavError(error)}`, {
          retryable: true,
        });
      }
    },
    async waitForPageState<T, A>(
      check: (arg: A) => T | null,
      arg: A,
      timeoutMs: number = DEFAULT_WAIT_TIMEOUT_MS,
    ): Promise<T> {
      try {
        // Playwright 的闭包序列化不携带 Node 侧变量：check 必须自包含，
        // 外部值经 arg 传入。此处类型收窄见接口注释。
        const handle = await page.waitForFunction(
          check as unknown as (value: never) => boolean | null,
          arg as never,
          {
            polling: STATE_POLL_INTERVAL_MS,
            timeout: timeoutMs,
          },
        );
        // 超时前 check 不可能返回 null（null 会继续轮询直到超时抛错）
        return (await handle.jsonValue()) as T;
      } catch (error) {
        throw new AppError(SOURCE_UNAVAILABLE, `等待页面状态超时：${describeNavError(error)}`, {
          retryable: true,
        });
      }
    },
    async evalInPage(fn) {
      try {
        return await page.evaluate(fn);
      } catch (error) {
        throw new AppError(SOURCE_UNAVAILABLE, `页面状态读取失败：${describeNavError(error)}`, {
          retryable: true,
        });
      }
    },
    async waitForTimeout(ms) {
      await page.waitForTimeout(ms);
    },
    async awaitSettled(options = {}) {
      const stableMs = options.stableMs ?? SETTLE_STABLE_MS;
      const maxMs = options.maxMs ?? SETTLE_MAX_MS;
      const startedAt = Date.now();
      let lastUrl = page.url();
      let lastChangeAt = startedAt;
      // 地址连续 stableMs 不变即稳定；超过 maxMs 按当前状态返回
      while (Date.now() - lastChangeAt < stableMs && Date.now() - startedAt < maxMs) {
        await page.waitForTimeout(SETTLE_POLL_MS);
        const current = page.url();
        if (current !== lastUrl) {
          lastUrl = current;
          lastChangeAt = Date.now();
        }
      }
      return { url: page.url(), html: await page.content() };
    },
    async readContent() {
      return { url: page.url(), html: await page.content() };
    },
    async waitForLoginToClear(login, options = {}) {
      const timeoutMs = options.timeoutMs ?? URL_LEAVE_TIMEOUT_MS;
      const pollMs = options.pollMs ?? URL_LEAVE_POLL_MS;
      const startedAt = Date.now();
      const onLoginPage = async (): Promise<boolean> =>
        login.urlPattern.test(page.url()) ||
        (login.htmlPattern !== undefined && login.htmlPattern.test(await page.content()));
      while (await onLoginPage()) {
        if (Date.now() - startedAt >= timeoutMs) return 'timeout';
        await page.waitForTimeout(pollMs);
      }
      return 'left';
    },
  };
}

async function waitReadySelector(page: CollectPage, adapter: SafeContextAdapter): Promise<void> {
  if (adapter.readySelector === undefined) {
    return;
  }
  try {
    await page.waitForSelector(adapter.readySelector, {
      state: 'attached',
      timeout: READY_SELECTOR_TIMEOUT_MS,
    });
  } catch {
    throw new AppError(SOURCE_UNAVAILABLE, `页面渲染超时（未出现 ${adapter.readySelector}）`, {
      retryable: true,
    });
  }
}

async function findChallengeSelector(
  page: CollectPage,
  adapter: SafeContextAdapter,
): Promise<string | null> {
  for (const selector of adapter.challengeSelectors) {
    if ((await page.$(selector)) !== null) {
      return selector;
    }
  }
  return null;
}

async function scrollPage(page: CollectPage): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
  });
  await page.waitForTimeout(SCROLL_SETTLE_MS);
}

// 滚动加载（zhipin 列表）：每轮滚 body + 所有大高差内部容器到底，
// 页面高度连续 SCROLL_SETTLE_ROUNDS 轮不变即认为到底。
async function scrollUntilSettled(page: CollectPage): Promise<void> {
  let lastHeight = -1;
  let stableRounds = 0;
  for (
    let round = 0;
    round < SCROLL_MAX_ROUNDS && stableRounds < SCROLL_SETTLE_ROUNDS;
    round += 1
  ) {
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
      const candidates = Array.from(document.querySelectorAll('*')).filter(
        (el) => el.scrollHeight > el.clientHeight + 100 && el.clientHeight > 200,
      ) as HTMLElement[];
      for (const el of candidates) el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(SCROLL_SETTLE_MS);
    const height = await page.evaluate(() => document.body.scrollHeight);
    if (height === lastHeight) {
      stableRounds += 1;
    } else {
      stableRounds = 0;
    }
    lastHeight = height;
  }
}

function describeNavError(error: unknown): string {
  if (error instanceof Error) {
    return error.message.includes('Timeout') ? '超时' : error.message;
  }
  return String(error);
}
