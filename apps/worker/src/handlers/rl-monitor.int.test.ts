import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLogger, identityDigest, type Db } from '@os/core';
import {
  createRlBrowserManager,
  launchBundledChromium,
  startRlMockSite,
  type RlLauncher,
  type RlMockSite,
} from '@os/collectors';
import { clearTables, createDb, TEST_DATABASE_URL } from '@os/core/testing';
import { RlSnapshotSchema } from '@os/shared';

import { createRlMonitorHandler, RL_BACKOFF_HOURS, type RlMonitorDeps } from './rl-monitor';
import { backoffUntil } from './rl-monitor-plan';

// 10-rl-monitor.md「回归测试」中处理器这一层：未登录、挑战页及部分分页失败不会清空基线；
// 休眠后补查、重复触发不重复入库；要求 Edge 的站点不用 Chrome 代查。
// 用测试数据库 + 本地模拟站点 + 真实浏览器；测试期间不向任何人投递提醒（只落待发送记录）。
const NOW = new Date('2026-12-26T14:00:00+08:00');
const EXPERT = 'expert-1001';

const bundledLauncher: RlLauncher = launchBundledChromium;

describe('RL 监测 handler（集成）', () => {
  let db: Db;
  let site: RlMockSite;
  let profileDir: string;
  let tmpDir: string;
  let snapshotPath: string;
  let log: ReturnType<typeof createLogger>;

  beforeAll(async () => {
    db = createDb(TEST_DATABASE_URL);
    site = await startRlMockSite();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-handler-'));
    profileDir = path.join(tmpDir, 'profiles');
    log = createLogger('rl-monitor-test', { level: 'silent' });
  });

  beforeEach(async () => {
    await clearTables(db);
    Object.assign(site.state, { loggedIn: true, identity: EXPERT, challenge: false, failHallPage: null });
    snapshotPath = path.join(tmpDir, `snapshots/${Math.random().toString(36).slice(2)}`, 'latest.json');
  });

  afterAll(async () => {
    await db.$disconnect();
    await site.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function seedAccount(siteName: 'talents_ai' | 'yanyun' = 'talents_ai', extra: Record<string, unknown> = {}) {
    return db.rlAccount.create({
      data: { site: siteName, account: 'main', enabled: true, identityDigest: identityDigest(EXPERT), ...extra },
    });
  }

  function createHandler(
    launch: RlLauncher = bundledLauncher,
    notify: RlMonitorDeps['notify'] = undefined,
  ): ReturnType<typeof createRlMonitorHandler> {
    const deps: RlMonitorDeps = {
      db,
      log,
      browser: createRlBrowserManager({ profileDir, launch, clock: { sleep: async () => undefined } }),
      now: () => NOW,
      sleep: async () => undefined,
      snapshotPath,
      retryDelayMs: 0,
      // 模拟站点对外也自称 talents_ai：按站点名注入它的适配器，而不是正式注册表里的那一个
      getAdapter: (siteName) => (siteName === 'talents_ai' ? site.adapter : null),
      notify,
    };
    return createRlMonitorHandler(deps);
  }

  const channelStates = () => db.rlChannelState.findMany({ orderBy: { channel: 'asc' } });

  it('手动检查：两个栏目入库，一轮结束导出快照', async () => {
    await seedAccount();

    await createHandler()({ trigger: 'manual' });

    expect(await db.rlItem.count()).toBe(6);
    expect((await channelStates()).map((state) => [state.channel, state.lastStatus])).toEqual([
      ['projects', 'ok'],
      ['notices', 'ok'],
    ]);
    const snapshot = RlSnapshotSchema.parse(JSON.parse(fs.readFileSync(snapshotPath, 'utf8')));
    expect(snapshot.channels.map((channel) => [channel.site, channel.channel, channel.items.length])).toEqual([
      ['talents_ai', 'projects', 4],
      ['talents_ai', 'notices', 2],
    ]);
  });

  it('未登录：记 login_required、只提醒一次，不清空已有基线', async () => {
    await seedAccount();
    await createHandler()({ trigger: 'manual' });
    site.state.loggedIn = false;

    await createHandler()({ trigger: 'manual' });
    await createHandler()({ trigger: 'manual' });

    expect((await channelStates()).map((state) => [state.channel, state.lastStatus])).toEqual([
      ['projects', 'login_required'],
      ['notices', 'login_required'],
    ]);
    const items = await db.rlItem.findMany();
    expect(items).toHaveLength(6);
    expect(items.every((item) => item.missStreak === 0)).toBe(true);
    const reminders = await db.rlReminder.findMany();
    expect(reminders.map((reminder) => reminder.kind)).toEqual(['login_required']);
  });

  it('退回登录页的那一刻弹一次本机提醒（平台 · 浏览器 · 账号别名 · 去登录），仍在登录暂停时不重复', async () => {
    await seedAccount();
    await createHandler()({ trigger: 'manual' });
    site.state.loggedIn = false;
    const notify = vi.fn<NonNullable<RlMonitorDeps['notify']>>(async () => undefined);

    await createHandler(bundledLauncher, notify)({ trigger: 'manual' });
    await createHandler(bundledLauncher, notify)({ trigger: 'manual' });

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('TalentsAI · Chrome · main · 去登录');
  });

  it('提醒弹不出来不影响入库：栏目状态照常记为未登录', async () => {
    await seedAccount();
    site.state.loggedIn = false;

    await createHandler(bundledLauncher, async () => {
      throw new Error('not authorized');
    })({ trigger: 'manual' });

    expect((await channelStates()).map((state) => state.lastStatus)).toEqual(['login_required', 'login_required']);
  });

  it('登录后一次手动检查即解除暂停', async () => {
    await seedAccount('talents_ai', { pausedReason: 'login_required' });
    await createHandler()({ trigger: 'manual' });

    expect((await db.rlAccount.findMany())[0]?.pausedReason).toBeNull();
  });

  it('挑战页：记 blocked 并退避一小时，之前读到的条目保留', async () => {
    await seedAccount();
    await createHandler()({ trigger: 'manual' });
    site.state.challenge = true;

    await createHandler()({ trigger: 'manual' });

    const account = await db.rlAccount.findFirstOrThrow();
    expect(account.backoffUntil).toEqual(backoffUntil(NOW, RL_BACKOFF_HOURS));
    expect((await channelStates()).map((state) => state.lastStatus)).toEqual(['blocked', 'blocked']);
    const statuses = (await db.rlCheck.findMany()).map((check) => check.status).sort();
    expect(statuses).toEqual(['blocked', 'blocked', 'ok', 'ok']);
    expect(await db.rlItem.count()).toBe(6);
  });

  it('尚未现场核对的站点：记 layout_changed（待验），不启动浏览器', async () => {
    await seedAccount('yanyun');
    const launch = vi.fn<RlLauncher>(bundledLauncher);

    await createHandler(launch)({ trigger: 'manual' });

    expect(launch).not.toHaveBeenCalled();
    const states = await channelStates();
    expect(states.map((state) => state.lastStatus)).toEqual(['layout_changed', 'layout_changed']);
    expect(states[0]?.lastDetail).toContain('待现场核对');
  });

  it('调度触发：未开启调度的账号不检查，也不导出快照', async () => {
    await seedAccount('talents_ai', { scheduleEnabled: false });
    const launch = vi.fn<RlLauncher>(bundledLauncher);

    await createHandler(launch)({ trigger: 'schedule' });

    expect(launch).not.toHaveBeenCalled();
    expect(await db.rlCheck.count()).toBe(0);
    expect(fs.existsSync(snapshotPath)).toBe(false);
  });

  it('该账号正在被检查（并发触发互斥）：不写任何记录', async () => {
    await seedAccount();
    const busy = vi.fn<RlLauncher>(async () => {
      throw new Error('profile is in use');
    });

    await expect(createHandler(busy)({ trigger: 'manual' })).resolves.toBeUndefined();

    expect(await db.rlCheck.count()).toBe(0);
  });

  it('浏览器打不开（如 Edge 未安装）：记 blocked 并退避，不换浏览器', async () => {
    await seedAccount();
    const broken = vi.fn<RlLauncher>(async () => {
      throw new Error('Executable does not exist');
    });

    await createHandler(broken)({ trigger: 'manual' });

    expect((await channelStates()).map((state) => state.lastStatus)).toEqual(['blocked', 'blocked']);
    expect((await db.rlAccount.findMany())[0]?.backoffUntil).not.toBeNull();
  });
});
