import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppError } from '@os/core';

import {
  BROWSER_UNAVAILABLE,
  createRlBrowserManager,
  RL_ACCOUNT_INVALID,
  type RlLauncher,
} from './rl-browser';
import { SOURCE_IN_USE } from './browser-manager';
import { startTestSite, type TestSite } from '../test-site/server';

// 10-rl-monitor.md：RL 浏览器入口。配置目录按站点 × 账号隔离；同一账号同时只运行一次；
// 平台要求 Edge 时用 Edge，Edge 不可用明确报错、不回退到 Chrome。
// 测试用 Playwright 自带的 Chromium 作为启动器（CI 没有安装 Chrome / Edge）。
const bundledLauncher: RlLauncher = (profileDir, { headless }) =>
  chromium.launchPersistentContext(profileDir, {
    headless,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });

const isAppError = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;

describe('RL 浏览器管理器（集成）', () => {
  let site: TestSite;
  let profileDir: string;

  beforeAll(async () => {
    site = await startTestSite();
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-profiles-'));
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
  });

  // site 在 beforeAll 才就绪，所以按需取
  const siteAdapter = () => ({ site: 'talents_ai', ...site.adapter });

  function create(launch: RlLauncher = bundledLauncher) {
    return createRlBrowserManager({
      profileDir,
      launch,
      clock: { sleep: async () => undefined },
    });
  }

  it('withAccount 提供 SafeContext，能导航到模拟站点', async () => {
    const html = await create().withAccount(
      siteAdapter(),
      'main',
      { browser: 'chrome', headed: false },
      (ctx) => ctx.fetchHtml(`${site.url}/list`).then((page) => page.html),
    );

    expect(html).toContain('data-test="list"');
  });

  it('配置目录位于 <profileDir>/rl/<site>/<account>，权限 0700', async () => {
    await create().withAccount(
      siteAdapter(),
      'main',
      { browser: 'chrome', headed: false },
      async () => undefined,
    );

    const dir = path.join(profileDir, 'rl', 'talents_ai', 'main');
    expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
  });

  it('同站不同账号使用各自的配置目录（账号隔离）', async () => {
    const manager = create();
    await manager.withAccount(
      siteAdapter(),
      'main',
      { browser: 'chrome', headed: false },
      async () => undefined,
    );
    await manager.withAccount(
      siteAdapter(),
      'second',
      { browser: 'chrome', headed: false },
      async () => undefined,
    );

    expect(fs.statSync(path.join(profileDir, 'rl', 'talents_ai', 'main')).isDirectory()).toBe(true);
    expect(fs.statSync(path.join(profileDir, 'rl', 'talents_ai', 'second')).isDirectory()).toBe(
      true,
    );
  });

  it('同一账号并发检查互斥：第二个立即抛 SOURCE_IN_USE', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const manager = create();
    const first = manager.withAccount(
      siteAdapter(),
      'busy',
      { browser: 'chrome', headed: false },
      async () => {
        await gate;
        return 'first';
      },
    );
    await expect(
      manager.withAccount(
        siteAdapter(),
        'busy',
        { browser: 'chrome', headed: false },
        async () => 'second',
      ),
    ).rejects.toSatisfy(isAppError(SOURCE_IN_USE));
    release();
    expect(await first).toBe('first');
  });

  it.each(['../x', 'Main', 'a/b', ''])('账号别名 %j 含非法字符时拒绝', async (account) => {
    await expect(
      create().withAccount(
        siteAdapter(),
        account,
        { browser: 'chrome', headed: false },
        async () => undefined,
      ),
    ).rejects.toSatisfy(isAppError(RL_ACCOUNT_INVALID));
  });

  it('平台要求 Edge：启动器收到 msedge；Edge 起不来时报可重试的 BROWSER_UNAVAILABLE，不回退到 Chrome', async () => {
    const launch = vi.fn<RlLauncher>(async (dir, { headless, channel }) => {
      if (channel === 'msedge') throw new Error('Executable does not exist');
      return bundledLauncher(dir, { headless, channel });
    });

    await expect(
      create(launch).withAccount(
        { ...siteAdapter(), site: 'vendetech' },
        'main',
        { browser: 'edge', headed: false },
        async () => 'x',
      ),
    ).rejects.toSatisfy((error: AppError) => error.code === BROWSER_UNAVAILABLE && error.retryable);

    expect(launch).toHaveBeenCalledTimes(1);
    expect(launch.mock.calls[0]?.[1].channel).toBe('msedge');
  });
});
