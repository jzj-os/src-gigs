import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppError } from '@os/core';

import { SOURCE_IN_USE, createBrowserManager } from './browser-manager';
import { startTestSite, type TestSite } from '../test-site/server';
import { registerAdapter } from '../adapters';

describe('BrowserManager（集成）', () => {
  let site: TestSite;
  let profileDir: string;

  beforeAll(async () => {
    site = await startTestSite();
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-profiles-'));
    registerAdapter(site.adapter);
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
  });

  it('withContext 提供 SafeContext，能导航到模拟站点并返回 HTML', async () => {
    const manager = createManager();
    const result = await manager.withContext(
      site.adapter.sourceCode,
      { headed: false },
      async (ctx) => ctx.fetchHtml(`${site.url}/list`),
    );
    expect(result.url).toBe(`${site.url}/list`);
    expect(result.html).toContain('data-test="list"');
  });

  it('profile 目录以 0700 权限创建，位于 BROWSER_PROFILE_DIR/<sourceCode>', async () => {
    const manager = createManager();
    await manager.withContext(site.adapter.sourceCode, { headed: false }, async () => undefined);

    const dir = path.join(profileDir, site.adapter.sourceCode);
    expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
  });

  it('同一来源并发调用互斥：第二个立即抛 SOURCE_IN_USE（进程内）', async () => {
    const manager = createManager();
    let resolveGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });

    const first = manager.withContext(site.adapter.sourceCode, { headed: false }, async () => {
      await gate;
      return 'first';
    });
    await expect(
      manager.withContext(site.adapter.sourceCode, { headed: false }, async () => 'second'),
    ).rejects.toSatisfy((error: AppError) => error.code === SOURCE_IN_USE);

    resolveGate();
    expect(await first).toBe('first');
  });

  it('顺序调用同一来源可以反复打开关闭', async () => {
    const manager = createManager();
    for (let i = 0; i < 2; i += 1) {
      await manager.withContext(site.adapter.sourceCode, { headed: false }, async (ctx) =>
        ctx.fetchHtml(`${site.url}/list`),
      );
    }
  });

  it('无 Adapter 的来源（manual）抛 ADAPTER_NOT_FOUND', async () => {
    const manager = createManager();
    await expect(
      manager.withContext('manual', { headed: false }, async () => 'x'),
    ).rejects.toSatisfy((error: AppError) => error.code === 'ADAPTER_NOT_FOUND');
  });

  function createManager() {
    return createBrowserManager({ profileDir });
  }

});
