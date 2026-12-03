import net from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { chromium } from 'playwright';

import { startTestSite, type TestSite } from '../test-site/server';
import { createRawCdpBrowser, type RawCdpBrowser } from './raw-cdp-page';
import type { CollectPage } from './collect-page';

/** 申请一个当前空闲的 TCP 端口（释放后使用） */
function freeTcpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('无法获取空闲端口'));
        return;
      }
      server.close(() => resolve(address.port));
    });
    server.on('error', reject);
  });
}

// 设计扩展（boss_zhipin，2026-12-03）：Playwright 的 connectOverCDP 会对
// 页面启用 Runtime 域，zhipin 客户端 JS 检测到后把页面跳到 about:blank。
// CDP 搭车模式改走裸 CDP WebSocket（只启用 Page 域）。本测试用带
// --remote-debugging-port 的真实 Chromium 验证 shim 的每个原语。
describe('RawCdpPage（集成）', () => {
  let site: TestSite;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let cdpEndpoint: string;
  let raw: RawCdpBrowser;

  beforeAll(async () => {
    site = await startTestSite();
    const port = await freeTcpPort();
    browser = await chromium.launch({ headless: true, args: [`--remote-debugging-port=${port}`] });
    cdpEndpoint = `http://127.0.0.1:${port}`;
    raw = createRawCdpBrowser(cdpEndpoint);
  });

  afterAll(async () => {
    await raw.close();
    await browser?.close();
    await site.close();
  });

  async function newPage(): Promise<CollectPage> {
    return raw.newPage();
  }

  it('goto 后能取到 URL 与完整 HTML', async () => {
    const page = await newPage();
    try {
      await page.goto(`${site.url}/list`, { waitUntil: 'load', timeout: 30_000 });
      expect(page.url()).toBe(`${site.url}/list`);
      const html = await page.content();
      expect(html).toContain('data-test="list"');
    } finally {
      await page.close();
    }
  });

  it('evaluate 执行页面内函数并返回值', async () => {
    const page = await newPage();
    try {
      await page.goto(`${site.url}/interact`, { waitUntil: 'load', timeout: 30_000 });
      const title = await page.evaluate(() => document.title);
      expect(typeof title).toBe('string');
      const absent = await page.evaluate(() => document.querySelector('[data-test="panel"]'));
      expect(absent).toBeNull();
    } finally {
      await page.close();
    }
  });

  it('click 触发页面事件处理器，waitForFunction 等到状态出现', async () => {
    const page = await newPage();
    try {
      await page.goto(`${site.url}/interact`, { waitUntil: 'load', timeout: 30_000 });
      await page.click('[data-test="load-detail"]', { timeout: 5000 });
      const handle = await page.waitForFunction(
        (arg) => {
          const state = (window as unknown as { __detail?: { ok?: boolean } }).__detail;
          return state?.ok === arg ? state : null;
        },
        true,
        { polling: 100, timeout: 5000 },
      );
      expect(await handle.jsonValue()).toMatchObject({ ok: true });
    } finally {
      await page.close();
    }
  });

  // boss_zhipin 的 afterListReady 等待 tab 高亮时以 undefined 为 arg 调用
  // waitForFunction：arg 必须像 Playwright 一样原样传 undefined，不能序列化
  // 成 JSON.parse(undefined)（页面内每次轮询都抛 SyntaxError，永远超时）
  it('waitForFunction 的 arg 为 undefined 时函数正常执行并返回值', async () => {
    const page = await newPage();
    try {
      const handle = await page.waitForFunction(() => 42, undefined, {
        polling: 100,
        timeout: 5000,
      });
      expect(await handle.jsonValue()).toBe(42);
    } finally {
      await page.close();
    }
  });

  it('waitForFunction 超时抛错，waitForSelector 能等到元素', async () => {
    const page = await newPage();
    try {
      await page.goto(`${site.url}/interact`, { waitUntil: 'load', timeout: 30_000 });
      await expect(
        page.waitForFunction(() => null, undefined, { polling: 100, timeout: 500 }),
      ).rejects.toThrow();
      await page.click('[data-test="load-detail"]', { timeout: 5000 });
      await page.waitForSelector('[data-test="panel"]', { state: 'attached', timeout: 5000 });
      const hit = await page.$('[data-test="panel"]');
      expect(hit).not.toBeNull();
      const miss = await page.$('[data-test="not-exist"]');
      expect(miss).toBeNull();
    } finally {
      await page.close();
    }
  });

  it('同一 URL 重复 goto（采集流程的会话检查 + 列表抓取）都能完成', async () => {
    const page = await newPage();
    try {
      const url = `${site.url}/list`;
      await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
      const first = await page.content();
      // 第二次导航 URL 不变，不能依赖 URL 变化判断加载完成
      await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
      expect(page.url()).toBe(url);
      expect(await page.content()).toContain('data-test="list"');
      expect(first).toContain('data-test="list"');
    } finally {
      await page.close();
    }
  });

  it('close 关闭自己创建的 target，不关闭浏览器', async () => {
    const page = await newPage();
    await page.goto(`${site.url}/list`, { waitUntil: 'load', timeout: 30_000 });
    await page.close();
    // 浏览器仍在服务（后续还能开新页）
    const page2 = await newPage();
    await page2.goto(`${site.url}/list`, { waitUntil: 'load', timeout: 30_000 });
    expect(await page2.content()).toContain('data-test="list"');
    await page2.close();
  });
});
