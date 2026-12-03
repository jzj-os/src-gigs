import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type AppError } from '@os/core';

import { createBossZhipinAdapter } from '../boss-zhipin/adapter';

import { createBrowserManager, type BrowserManager } from './browser-manager';
import { startTestSite, type TestSite } from '../test-site/server';
import { registerAdapter } from '../adapters';
import type { SourceAdapter } from '../types';

// 设计扩展（boss_zhipin，2026-12-03）：详情数据无法通过直接导航 URL 获取，
// Adapter 需要在当前页面交互（点击卡片 → 等待面板 → 读取页面全局状态）。
// SafeContext 提供受控的 clickInPage / waitForSelectorInPage / evalInPage。
describe('SafeContext 页面交互（集成）', () => {
  let site: TestSite;
  let profileDir: string;
  let manager: BrowserManager;

  beforeAll(async () => {
    site = await startTestSite();
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-safe-ctx-int-'));
    registerAdapter(site.adapter);
    registerAdapter(lazyAdapter(site));
    registerAdapter(scrollAdapter(site));
    manager = createBrowserManager({ profileDir, random: () => 0, sleep: async () => undefined });
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
  });

  it(
    'clickInPage → waitForSelectorInPage → evalInPage 完成一次交互式读取',
    { timeout: 60_000 },
    async () => {
      const result = await manager.withContext(
        site.adapter.sourceCode,
        { headed: false },
        async (ctx) => {
          await ctx.fetchHtml(`${site.url}/interact`);
          await ctx.clickInPage('[data-test="load-detail"]');
          await ctx.waitForSelectorInPage('[data-test="panel"]');
          return ctx.evalInPage(() => {
            const state = (window as unknown as { __detail?: { ok?: boolean } }).__detail;
            return state?.ok === true;
          });
        },
      );
      expect(result).toBe(true);
    },
  );

  it('clickInPage 元素不存在时抛可重试的 SOURCE_UNAVAILABLE', { timeout: 60_000 }, async () => {
    await expect(
      manager.withContext(site.adapter.sourceCode, { headed: false }, async (ctx) => {
        await ctx.fetchHtml(`${site.url}/interact`);
        return ctx.clickInPage('[data-test="not-exist"]');
      }),
    ).rejects.toSatisfy(
      (error: AppError) => error.code === 'SOURCE_UNAVAILABLE' && error.retryable,
    );
  });

  it('waitForSelectorInPage 超时抛可重试的 SOURCE_UNAVAILABLE', { timeout: 60_000 }, async () => {
    await expect(
      manager.withContext(site.adapter.sourceCode, { headed: false }, async (ctx) => {
        await ctx.fetchHtml(`${site.url}/interact`);
        return ctx.waitForSelectorInPage('[data-test="not-exist"]', 500);
      }),
    ).rejects.toSatisfy(
      (error: AppError) => error.code === 'SOURCE_UNAVAILABLE' && error.retryable,
    );
  });

  it('clickInPage 受限速约束：超过 maxPagesPerRun 抛 PAGE_LIMIT_REACHED', async () => {
    const limited = createBrowserManager({
      profileDir,
      random: () => 0,
      sleep: async () => undefined,
    });
    await expect(
      limited.withContext(
        site.adapter.sourceCode,
        { headed: false, rateLimit: { maxPagesPerRun: 1 } },
        async (ctx) => {
          await ctx.fetchHtml(`${site.url}/interact`);
          return ctx.clickInPage('[data-test="load-detail"]');
        },
      ),
    ).rejects.toSatisfy((error: AppError) => error.code === 'PAGE_LIMIT_REACHED');
  });

  it('fetchHtml 等待 adapter.readySelector 出现后再返回内容', { timeout: 60_000 }, async () => {
    const result = await manager.withContext('lazy_site', { headed: false }, (ctx) =>
      ctx.fetchHtml(`${site.url}/lazy`),
    );
    expect(result.html).toContain('data-test="lazy-ready"');
  });

  it(
    'scrollForFullList 的 Adapter 在 fetchHtml 时滚动加载全部条目',
    { timeout: 60_000 },
    async () => {
      const result = await manager.withContext('scroll_site', { headed: false }, (ctx) =>
        ctx.fetchHtml(`${site.url}/infinite-list`),
      );
      expect(result.html).toContain('条目8');
    },
  );
});

/** test_site 的副本，额外声明 readySelector（客户端延迟渲染页面） */
function lazyAdapter(site: TestSite): SourceAdapter {
  return {
    ...site.adapter,
    sourceCode: 'lazy_site',
    readySelector: '[data-test="lazy-ready"]',
  };
}

/** test_site 的副本，额外声明 scrollForFullList（滚动加载全部条目） */
function scrollAdapter(site: TestSite): SourceAdapter {
  return {
    ...site.adapter,
    sourceCode: 'scroll_site',
    scrollForFullList: true,
  };
}

// boss_zhipin 风控（2026-12-03）：连续点击后平台会弹"安全验证"页
//（passport/zp/verify）。collectDetail 必须识别跳转并抛 CHALLENGE_DETECTED
//（干净暂停、人工处理），而不是傻等 _jobInfo 超时、把验证页当列表傻点。
describe('collectDetail 识别安全验证跳转（集成）', () => {
  let verifySite: TestSite;
  let verifyProfileDir: string;
  let verifyManager: BrowserManager;

  beforeAll(async () => {
    verifySite = await startTestSite();
    verifyProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-verify-int-'));
    verifyManager = createBrowserManager({
      profileDir: verifyProfileDir,
      random: () => 0,
      sleep: async () => undefined,
    });
  });

  afterAll(async () => {
    await verifySite.close();
    fs.rmSync(verifyProfileDir, { recursive: true, force: true });
  });

  it('点击卡片后跳转到安全验证页时抛 CHALLENGE_DETECTED', { timeout: 120_000 }, async () => {
    const hostname = new URL(verifySite.url).hostname;
    const bossLike = {
      ...createBossZhipinAdapter(),
      allowedHosts: [hostname],
      sessionCheckUrl: verifySite.url,
      readySelector: undefined,
    };
    registerAdapter(bossLike);
    const result = await verifyManager.withContext(
      bossLike.sourceCode,
      { headed: false, rateLimit: { minIntervalMs: 3000 } },
      async (ctx) => {
        await ctx.fetchHtml(`${verifySite.url}/app-verify-redirect`);
        try {
          await bossLike.collectDetail?.(ctx, {
            externalId: '9001',
            url: `${verifySite.url}/jobs/9001.html`,
            title: '验证跳转岗位',
          });
          return 'no-error';
        } catch (error) {
          return `code=${(error as AppError).code}`;
        }
      },
    );
    expect(result).toBe('code=CHALLENGE_DETECTED');
  });
});
