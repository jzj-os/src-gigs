import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError, createLogger, identityDigest, type Db } from '@os/core';
import {
  createRlBrowserManager,
  launchBundledChromium,
  startRlMockSite,
  type RlLauncher,
  type RlMockSite,
} from '@os/collectors';
import { clearTables, createDb, TEST_DATABASE_URL } from '@os/core/testing';
import { RlSnapshotSchema } from '@os/shared';

import { runRlCheckNow, runRlLogin, setRlSchedule, type RlOpsDeps } from './rl-ops';

// 10-rl-monitor.md「每轮流程和人工登录」：手动检查、调度开关、本人登录与身份绑定。
// 登录页、验证码都由本人在浏览器窗口里完成；程序只在确认后判定登录状态并保存身份摘要。
const EXPERT = 'expert-1001';

// 测试里强制无头：CLI 登录本来是有界面的
const headlessLauncher: RlLauncher = (profileDir) =>
  launchBundledChromium(profileDir, { headless: true, channel: 'chrome' });

const isValidationError = (error: unknown) =>
  error instanceof AppError && error.code === 'VALIDATION_ERROR';

describe('RL CLI 操作（集成）', () => {
  let db: Db;
  let site: RlMockSite;
  let tmpDir: string;
  let log: ReturnType<typeof createLogger>;

  beforeAll(async () => {
    db = createDb(TEST_DATABASE_URL);
    site = await startRlMockSite();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-ops-'));
    log = createLogger('rl-ops-test', { level: 'silent' });
  });

  beforeEach(async () => {
    await clearTables(db);
    Object.assign(site.state, {
      loggedIn: true,
      identity: EXPERT,
      challenge: false,
      loginRedirectMs: null,
      lateIdentityMs: null,
    });
  });

  afterAll(async () => {
    await db.$disconnect();
    await site.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function deps(overrides: Partial<RlOpsDeps> = {}): RlOpsDeps & { readonly snapshotPath: string } {
    return {
      db,
      log,
      browser: createRlBrowserManager({
        profileDir: path.join(tmpDir, 'profiles'),
        launch: headlessLauncher,
        clock: { sleep: async () => undefined },
      }),
      getAdapter: (siteName) => (siteName === 'talents_ai' ? site.adapter : null),
      now: () => new Date('2026-12-26T14:00:00+08:00'),
      waitForConfirm: async () => undefined,
      snapshotPath: path.join(tmpDir, 'latest.json'),
      ...overrides,
    };
  }

  async function seed(extra: Record<string, unknown> = {}) {
    return db.rlAccount.create({
      data: { site: 'talents_ai', account: 'main', enabled: true, ...extra },
    });
  }

  it('rl:login：本人登录后解除登录暂停，并只保存页面身份标识的摘要', async () => {
    await seed({ pausedReason: 'login_required', identityDigest: null });

    const result = await runRlLogin(deps(), 'talents_ai');

    expect(result.outcome).toBe('logged_in');
    expect(result.bound).toBe(true);
    const account = await db.rlAccount.findFirstOrThrow();
    expect(account.pausedReason).toBeNull();
    expect(account.identityDigest).toBe(identityDigest(EXPERT));
    expect(account.identityBoundAt).not.toBeNull();
    expect(JSON.stringify(account)).not.toContain(EXPERT);
  });

  it('rl:login：页头用户名在页面加载后才渲染（单页应用）时，等页面稳定再读，照样能绑定', async () => {
    site.state.lateIdentityMs = 900;
    await seed({ pausedReason: null, identityDigest: null });

    const result = await runRlLogin(deps(), 'talents_ai');

    expect(result.outcome).toBe('logged_in');
    expect(result.bound).toBe(true);
    expect((await db.rlAccount.findFirstOrThrow()).identityDigest).toBe(identityDigest(EXPERT));
  });

  it('rl:login --wait：不靠回车，页面自己离开登录页后判定为已登录', async () => {
    await seed({ pausedReason: 'login_required', identityDigest: null });
    // 登录页带「800ms 后跳回入口」的脚本，并被视为本人已完成登录
    Object.assign(site.state, { loggedIn: false, identity: null, loginRedirectMs: 800 });

    const result = await runRlLogin(deps(), 'talents_ai', 'main', {
      waitForLogin: { timeoutMs: 10_000, pollMs: 100 },
    });

    expect(result).toMatchObject({ outcome: 'logged_in', bound: true });
    expect((await db.rlAccount.findFirstOrThrow()).pausedReason).toBeNull();
  });

  it('rl:login --wait：到时限仍未登录，如实报告未登录且不改动账号', async () => {
    await seed({ pausedReason: 'login_required', identityDigest: null });
    Object.assign(site.state, { loggedIn: false, identity: null });

    const result = await runRlLogin(deps(), 'talents_ai', 'main', {
      waitForLogin: { timeoutMs: 1500, pollMs: 100 },
    });

    expect(result.outcome).toBe('logged_out');
    const account = await db.rlAccount.findFirstOrThrow();
    expect(account.pausedReason).toBe('login_required');
    expect(account.identityDigest).toBeNull();
  });

  it('rl:login：仍未登录时不改动账号', async () => {
    await seed({ pausedReason: 'login_required', identityDigest: null });
    site.state.loggedIn = false;

    const result = await runRlLogin(deps(), 'talents_ai');

    expect(result.outcome).toBe('logged_out');
    const account = await db.rlAccount.findFirstOrThrow();
    expect(account.pausedReason).toBe('login_required');
    expect(account.identityDigest).toBeNull();
  });

  it('rl:login：账号识别点待验的站点只解除暂停，不绑定身份并如实说明', async () => {
    await seed({ pausedReason: 'login_required' });

    const result = await runRlLogin(
      deps({ getAdapter: () => ({ ...site.adapter, identity: null }) }),
      'talents_ai',
    );

    expect(result).toMatchObject({ outcome: 'logged_in', bound: false });
    expect(result.lines.join('\n')).toContain('待现场核对');
    expect((await db.rlAccount.findFirstOrThrow()).identityDigest).toBeNull();
  });

  it.each([
    ['未知平台代码', 'linkedin'],
    ['尚未现场核对的站点', 'yanyun'],
  ])('rl:login 拒绝：%s（不打开浏览器）', async (_label, siteName) => {
    const launch = vi.fn<RlLauncher>(headlessLauncher);

    await expect(runRlLogin(deps({ browser: createRlBrowserManager({ profileDir: tmpDir, launch }) }), siteName)).rejects.toSatisfy(
      isValidationError,
    );
    expect(launch).not.toHaveBeenCalled();
  });

  it('rl:check：只检查指定账号，并打印各栏目状态', async () => {
    await seed({ identityDigest: identityDigest(EXPERT) });
    await db.rlAccount.create({ data: { site: 'siriser', account: 'main', enabled: true, identityDigest: null } });

    const lines = await runRlCheckNow(deps(), { site: 'talents_ai', account: 'main' });

    expect(lines.join('\n')).toContain('TalentsAI（talents_ai）/main');
    expect(lines.join('\n')).toContain('调度关');
    expect(lines.map((line) => line.trim())).toContain('项目  ok/complete  检查 2026-12-26 14:00  成功 2026-12-26 14:00');
    expect(await db.rlItem.count()).toBe(6);
    const snapshot = RlSnapshotSchema.parse(JSON.parse(fs.readFileSync(path.join(tmpDir, 'latest.json'), 'utf8')));
    expect(snapshot.channels.map((channel) => channel.site)).toEqual(['talents_ai', 'talents_ai']);
  });

  it('rl:schedule：按站点开关调度，未知平台代码被拒绝', async () => {
    await seed();
    await db.rlAccount.create({ data: { site: 'siriser', account: 'main', enabled: true } });

    expect(await setRlSchedule(db, 'talents_ai', true)).toContain('1 个账号');
    expect(
      (await db.rlAccount.findMany({ where: { site: 'talents_ai' } })).every((row) => row.scheduleEnabled),
    ).toBe(true);
    expect(
      (await db.rlAccount.findMany({ where: { site: 'siriser' } })).every((row) => !row.scheduleEnabled),
    ).toBe(true);
    await setRlSchedule(db, 'talents_ai', false);
    expect((await db.rlAccount.findFirstOrThrow()).scheduleEnabled).toBe(false);
    await expect(setRlSchedule(db, 'linkedin', true)).rejects.toSatisfy(isValidationError);
  });
});
