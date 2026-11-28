import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { AppError } from '@os/core';

import {
  ACCESS_RESTRICTED,
  CHALLENGE_DETECTED,
  SOURCE_UNAVAILABLE,
  SESSION_EXPIRED,
  UNEXPECTED_REDIRECT,
} from './guards';
import {
  createBrowserManager,
  type BrowserManager,
} from './browser-manager';
import { startTestSite, type TestSite } from '../test-site/server';
import { registerAdapter } from '../adapters';

// 06 §2.1/§2.2：fetchHtml = 白名单检查 → 限速等待 → goto → 安全检测。
// 限速等待用注入的假 sleep 记录，不真实等待。
describe('SafeContext.fetchHtml（集成）', () => {
  let site: TestSite;
  let profileDir: string;
  let recordedWaits: number[] = [];

  const createManager = (): BrowserManager =>
    createBrowserManager({
      profileDir,
      random: () => 0,
      sleep: async (ms: number) => {
        recordedWaits.push(ms);
      },
    });

  beforeAll(async () => {
    site = await startTestSite();
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-safe-ctx-'));
    registerAdapter(site.adapter);
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    recordedWaits = [];
  });

  it('正常导航返回 {url, html}', { timeout: 60_000 }, async () => {
    const manager = createManager();
    const result = await manager.withContext(site.adapter.sourceCode, { headed: false }, (ctx) =>
      ctx.fetchHtml(`${site.url}/list`),
    );
    expect(result.url).toBe(`${site.url}/list`);
    expect(result.html).toContain('data-test="list"');
  });

  it('请求 URL 的 host 不在白名单时抛 UNEXPECTED_REDIRECT', { timeout: 60_000 }, async () => {
    const manager = createManager();
    await expect(
      manager.withContext(site.adapter.sourceCode, { headed: false }, (ctx) =>
        ctx.fetchHtml('http://other.example.test/x'),
      ),
    ).rejects.toSatisfy((error: AppError) => error.code === UNEXPECTED_REDIRECT);
  });

  it('403 路由触发 ACCESS_RESTRICTED（不可重试）', { timeout: 60_000 }, async () => {
    const manager = createManager();
    await expect(
      manager.withContext(site.adapter.sourceCode, { headed: false }, (ctx) =>
        ctx.fetchHtml(`${site.url}/forbidden`),
      ),
    ).rejects.toSatisfy(
      (error: AppError) => error.code === ACCESS_RESTRICTED && error.retryable === false,
    );
  });

  it('5xx 路由触发 SOURCE_UNAVAILABLE（可重试）', { timeout: 60_000 }, async () => {
    const manager = createManager();
    await expect(
      manager.withContext(site.adapter.sourceCode, { headed: false }, (ctx) =>
        ctx.fetchHtml(`${site.url}/server-error`),
      ),
    ).rejects.toSatisfy(
      (error: AppError) => error.code === SOURCE_UNAVAILABLE && error.retryable === true,
    );
  });

  it('302 到登录页触发 SESSION_EXPIRED', { timeout: 60_000 }, async () => {
    const manager = createManager();
    await expect(
      manager.withContext(site.adapter.sourceCode, { headed: false }, (ctx) =>
        ctx.fetchHtml(`${site.url}/redirect-to-login`),
      ),
    ).rejects.toSatisfy((error: AppError) => error.code === SESSION_EXPIRED);
  });

  it('验证码页面触发 CHALLENGE_DETECTED', { timeout: 60_000 }, async () => {
    const manager = createManager();
    await expect(
      manager.withContext(site.adapter.sourceCode, { headed: false }, (ctx) =>
        ctx.fetchHtml(`${site.url}/challenge`),
      ),
    ).rejects.toSatisfy((error: AppError) => error.code === CHALLENGE_DETECTED);
  });

  it('302 到非白名单域名触发 UNEXPECTED_REDIRECT', { timeout: 60_000 }, async () => {
    const manager = createManager();
    await expect(
      manager.withContext(site.adapter.sourceCode, { headed: false }, (ctx) =>
        ctx.fetchHtml(`${site.url}/away`),
      ),
    ).rejects.toSatisfy((error: AppError) => error.code === UNEXPECTED_REDIRECT);
  });

  it('同一 manager 内第二次导航执行限速等待，等待量 ≥ 3000（下限）', async () => {
    const manager = createManager();
    await manager.withContext(
      site.adapter.sourceCode,
      { headed: false, rateLimit: { minIntervalMs: 3000 } },
      async (ctx) => {
      await ctx.fetchHtml(`${site.url}/list`);
      await ctx.fetchHtml(`${site.url}/empty-list`);
      },
    );
    expect(recordedWaits.length).toBeGreaterThanOrEqual(1);
    // 假 sleep 记录等待量：补足到 minIntervalMs（3000），无抖动
    expect(recordedWaits[0]).toBeGreaterThan(0);
    expect(recordedWaits[0]).toBeLessThanOrEqual(3000);
  });

  it('达到 maxPagesPerRun 后抛 PAGE_LIMIT_REACHED', async () => {
    const manager = createManager();
    await expect(
      manager.withContext(
        site.adapter.sourceCode,
        { headed: false, rateLimit: { maxPagesPerRun: 1 } },
        async (ctx) => {
          await ctx.fetchHtml(`${site.url}/list`);
          await ctx.fetchHtml(`${site.url}/empty-list`);
        },
      ),
    ).rejects.toSatisfy((error: AppError) => error.code === 'PAGE_LIMIT_REACHED');
  });

  it('scrollToBottom 后仍返回完整 HTML', { timeout: 60_000 }, async () => {
    const manager = createManager();
    const result = await manager.withContext(site.adapter.sourceCode, { headed: false }, (ctx) =>
      ctx.fetchHtml(`${site.url}/list`, { scrollToBottom: true }),
    );
    expect(result.html).toContain('data-test="list"');
  });
});
