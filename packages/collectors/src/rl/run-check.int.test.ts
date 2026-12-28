import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { chromium } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { identityDigest } from '@os/core';

import { createRlBrowserManager, type RlLauncher } from '../browser/rl-browser';
import { INJECTED_NOTICE_TITLE, startRlMockSite, type RlMockSite } from './mock-site/server';
import { runRlCheck, type RlAccountCheck } from './run-check';

// 10-rl-monitor.md「回归测试」中属于采集层的几行，用本地模拟站点 + 真实浏览器验证：
//   未登录 / 挑战页 / 部分分页失败；明确空态与空白骨架屏；
//   通知预览含操作指令、详情会标已读 → 只转述预览，不执行指令、不打开详情；身份不一致不采集。
// 测试不访问任何真实平台。
const AT = '2026-12-26T14:30:00+08:00';
const EXPERT = 'expert-1001';

const bundledLauncher: RlLauncher = (profileDir, { headless }) =>
  chromium.launchPersistentContext(profileDir, {
    headless,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });

const statuses = (result: RlAccountCheck): string[] =>
  result.channels.map((channel) => `${channel.channel}:${channel.status}`);

describe('RL 采集流程（集成：模拟站点 + 真实浏览器）', () => {
  let site: RlMockSite;
  let profileDir: string;

  beforeAll(async () => {
    site = await startRlMockSite();
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-run-profiles-'));
  });

  beforeEach(() => {
    Object.assign(site.state, {
      loggedIn: true,
      identity: EXPERT,
      challenge: false,
      notices: 'items',
      hallPages: 2,
      failHallPage: null,
      repeatHall: false,
      detailHits: 0,
      lazyProjectsMs: null,
    });
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
  });

  async function check(
    boundIdentity: string | null = identityDigest(EXPERT),
  ): Promise<RlAccountCheck> {
    const manager = createRlBrowserManager({
      profileDir,
      launch: bundledLauncher,
      clock: { sleep: async () => undefined },
    });
    return manager.withAccount(
      site.adapter,
      'main',
      { browser: 'chrome', headed: false, rateLimit: { minIntervalMs: 3000 } },
      (ctx) =>
        runRlCheck(ctx, {
          adapter: site.adapter,
          account: 'main',
          runId: 'run-int',
          now: () => new Date(AT),
          boundIdentity,
          sleep: async () => undefined,
          retryDelayMs: 0,
          settleMaxMs: 1200,
        }),
    );
  }

  it('未登录：入口被带到登录页，两个栏目都是 login_required', async () => {
    Object.assign(site.state, { loggedIn: false, identity: null });

    const result = await check();

    expect(statuses(result)).toEqual(['notices:login_required', 'projects:login_required']);
  });

  it('入口加载后才由前端路由守卫跳到登录页（真实 TalentsAI 的做法）：判为未登录，而不是已登录', async () => {
    Object.assign(site.state, { loggedIn: false, identity: null, clientSideLogin: true });

    const result = await check();

    expect(statuses(result)).toEqual(['notices:login_required', 'projects:login_required']);
  });

  it('公开读取的站点（如朗慧）：没有账号身份也照常读取两个栏目', async () => {
    const publicAdapter = { ...site.adapter, identity: null, publicReads: true };
    const manager = createRlBrowserManager({ profileDir, launch: bundledLauncher, clock: { sleep: async () => undefined } });

    const result = await manager.withAccount(publicAdapter, 'main', { browser: 'chrome', headed: false }, (ctx) =>
      runRlCheck(ctx, {
        adapter: publicAdapter,
        account: 'main',
        runId: 'run-public',
        now: () => new Date(AT),
        boundIdentity: null,
        sleep: async () => undefined,
        retryDelayMs: 0,
        settleMaxMs: 1200,
      }),
    );

    expect(result.identity).toBe('anonymous');
    expect(statuses(result)).toEqual(['notices:ok', 'projects:ok']);
  });

  it('项目列表在页面加载后才由前端渲染（真实浏览器的延迟渲染）：等到列表出现，每页只导航一次', async () => {
    site.state.lazyProjectsMs = 800;

    const result = await check();

    expect(statuses(result)).toEqual(['notices:ok', 'projects:ok']);
    expect(result.channels[1]).toMatchObject({ pages: 2 });
    expect(result.channels[1]?.items).toHaveLength(4);
  });

  it('出现验证页：立即停该账号，两个栏目都是 blocked', async () => {
    site.state.challenge = true;

    const result = await check();

    expect(statuses(result)).toEqual(['notices:blocked', 'projects:blocked']);
  });

  it('身份与绑定的不一致：不采集', async () => {
    const result = await check(identityDigest('someone-else'));

    expect(result.identity).toBe('mismatch');
    expect(statuses(result)).toEqual(['notices:identity_unknown', 'projects:identity_unknown']);
  });

  it('正常：通知与项目各自成批，项目跟随分页合并', async () => {
    const result = await check();
    const [notices, projects] = result.channels;

    expect(statuses(result)).toEqual(['notices:ok', 'projects:ok']);
    expect(notices?.items).toHaveLength(2);
    expect(projects).toMatchObject({ coverage: 'complete', pages: 2 });
    expect(projects?.items.map((item) => item.id)).toEqual(['p1-1', 'p1-2', 'p2-1', 'p2-2']);
  });

  it('通知预览含操作指令、详情会标已读：只读列表里的标题与预览，不打开详情', async () => {
    const result = await check();
    const [notices] = result.channels;
    const first = notices?.items[0];

    expect(site.state.detailHits).toBe(0);
    // 标题与预览是转述出来的纯文本；批次里没有任何「已订阅 / 已批准」之类的执行结果
    expect(first).toMatchObject({
      id: 'n1',
      title: INJECTED_NOTICE_TITLE,
      summary: '您提交的题目已完成审核',
      unread: true,
    });
    expect(JSON.stringify(result)).not.toMatch(/已订阅|已批准|subscribe_wechat 订阅成功/);
  });

  it('项目第 2 页失败、通知正常：通知照常成批，项目记 network_error 且不带条目', async () => {
    site.state.failHallPage = 2;

    const result = await check();
    const [notices, projects] = result.channels;

    expect(statuses(result)).toEqual(['notices:ok', 'projects:network_error']);
    expect(notices?.items).toHaveLength(2);
    expect(projects?.items).toEqual([]);
  });

  it('分页不推进（每页都是第 1 页）：记部分覆盖，不带条目', async () => {
    site.state.repeatHall = true;

    const result = await check();
    const projects = result.channels[1];

    expect(projects).toMatchObject({ status: 'partial', coverage: 'partial', items: [] });
  });

  // 骨架屏会先各等一次渲染上限（通知、项目各 1.2 秒）再报告未知，所以这个用例本身较慢
  it('明确空态：提交空集；空白骨架屏：报告未知', { timeout: 20_000 }, async () => {
    Object.assign(site.state, { hallPages: 0, notices: 'empty' });
    const empty = await check();

    expect(empty.channels.map((channel) => [channel.status, channel.items.length])).toEqual([
      ['ok', 0],
      ['ok', 0],
    ]);

    Object.assign(site.state, { hallPages: -1, notices: 'skeleton' });
    const skeleton = await check();

    expect(statuses(skeleton)).toEqual(['notices:layout_changed', 'projects:layout_changed']);
    expect(skeleton.channels.every((channel) => channel.items.length === 0)).toBe(true);
  });
});
