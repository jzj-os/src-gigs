import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppError } from '@os/core';

import { SOURCE_IN_USE, createBrowserManager } from './browser-manager';
import { BROWSER_NOT_RUNNING } from '../codes';
import { startTestSite, type TestSite } from '../test-site/server';
import { registerAdapter } from '../adapters';

// 设计扩展（boss_zhipin，2026-12-03）：CDP 搭车模式——来源 config 提供
// cdpEndpoint 时，BrowserManager 不再自己启动浏览器，而是
// connectOverCDP 到已运行的调试浏览器（用户手动启动的真实 Chrome）。
describe('BrowserManager CDP 模式（集成）', () => {
  let site: TestSite;
  let profileDir: string;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let cdpEndpoint: string;

  beforeAll(async () => {
    site = await startTestSite();
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-profiles-cdp-'));
    registerAdapter(site.adapter);
    const port = await freeTcpPort();
    browser = await chromium.launch({ headless: true, args: [`--remote-debugging-port=${port}`] });
    cdpEndpoint = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await browser?.close();
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
  });

  it('cdpEndpoint 有值时连接调试浏览器采集，不创建本地 profile 目录', async () => {
    const manager = createBrowserManager({ profileDir });
    const result = await manager.withContext(
      site.adapter.sourceCode,
      { headed: false, cdpEndpoint },
      async (ctx) => ctx.fetchHtml(`${site.url}/list`),
    );
    expect(result.url).toBe(`${site.url}/list`);
    expect(result.html).toContain('data-test="list"');
    // CDP 模式搭车外部浏览器，不需要也不应该动本地 profile
    expect(fs.existsSync(path.join(profileDir, site.adapter.sourceCode))).toBe(false);
  });

  it('CDP 模式同样受 SOURCE_IN_USE 进程内互斥保护', async () => {
    const manager = createBrowserManager({ profileDir });
    let resolveGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });
    const first = manager.withContext(
      site.adapter.sourceCode,
      { headed: false, cdpEndpoint },
      async () => {
        await gate;
        return 'first';
      },
    );
    await expect(
      manager.withContext(
        site.adapter.sourceCode,
        { headed: false, cdpEndpoint },
        async () => 'second',
      ),
    ).rejects.toSatisfy((error: AppError) => error.code === SOURCE_IN_USE);
    resolveGate();
    expect(await first).toBe('first');
  });

  it('调试浏览器未运行时抛可重试的 BROWSER_NOT_RUNNING', async () => {
    const manager = createBrowserManager({ profileDir });
    const deadPort = await deadTcpPort();
    try {
      await manager.withContext(
        site.adapter.sourceCode,
        { headed: false, cdpEndpoint: `http://127.0.0.1:${deadPort}` },
        async () => 'x',
      );
      throw new Error('应当抛错');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.code).toBe(BROWSER_NOT_RUNNING);
      expect(appError.retryable).toBe(true);
    }
  });

  it('cdpEndpoint 未提供时仍走本地启动路径（行为不变）', async () => {
    const manager = createBrowserManager({ profileDir });
    const result = await manager.withContext(
      site.adapter.sourceCode,
      { headed: false },
      async (ctx) => ctx.fetchHtml(`${site.url}/list`),
    );
    expect(result.html).toContain('data-test="list"');
  });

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

  /** 找一个确定没有进程监听的端口：占用后立即释放，竞争概率可忽略 */
  function deadTcpPort(): Promise<number> {
    return freeTcpPort();
  }
});
