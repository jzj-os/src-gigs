import type { Page } from 'playwright';

import { AppError } from '@os/core';

import type { SourceAdapter } from '../types';
import { SOURCE_UNAVAILABLE, UNEXPECTED_REDIRECT, evaluateGuards, hostOf } from './guards';
import type { RateLimiter } from './rate-limit';

// 06-collector.md §2.1：Adapter 只能通过 SafeContext 有限接口访问页面。
// fetchHtml = 域名白名单检查 → 等待限速 → goto → §2.3 安全检测。
// 只返回 {url, html}；Adapter 的解析全部基于 HTML 字符串，在线采集和
// Fixture 测试共用同一套解析代码。
export interface SafeContextFetchOptions {
  readonly scrollToBottom?: boolean;
  /** 跳过 §2.3 安全检测（仅 source:login 打开登录页时使用） */
  readonly skipGuards?: boolean;
}

export interface SafeContext {
  fetchHtml(url: string, opts?: SafeContextFetchOptions): Promise<{ url: string; html: string }>;
}

const NAVIGATION_TIMEOUT_MS = 60_000;
const SCROLL_SETTLE_MS = 800;

export function createSafeContext(
  page: Page,
  adapter: SourceAdapter,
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
      if (opts.scrollToBottom === true) {
        await scrollPage(page);
      }
      return { url: finalUrl, html: await page.content() };
    },
  };
}

async function findChallengeSelector(page: Page, adapter: SourceAdapter): Promise<string | null> {
  for (const selector of adapter.challengeSelectors) {
    if ((await page.$(selector)) !== null) {
      return selector;
    }
  }
  return null;
}

async function scrollPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
  });
  await page.waitForTimeout(SCROLL_SETTLE_MS);
}

function describeNavError(error: unknown): string {
  if (error instanceof Error) {
    return error.message.includes('Timeout') ? '超时' : error.message;
  }
  return String(error);
}
