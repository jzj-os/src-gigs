import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Command } from 'commander';

import type { RlBrowserManager } from '@os/collectors';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ingestRlBatch, type Db } from '@os/core';
import {
  clearTables,
  createDb,
  makeRlFailedBatch,
  makeRlProjectItem,
  makeRlProjectsBatch,
  TEST_DATABASE_URL,
} from '@os/core/testing';

import { registerRlCommands } from './rl-commands';

// 10-rl-monitor.md：`pnpm cli rl:*` 命令接线的端到端行为（参数解析、输出、失败退出）。
// 命令逻辑在 rl-accounts / rl-export / rl-report 里，这里只验证装配。
const NOW = new Date('2026-12-26T14:35:00+08:00');
const T1430 = '2026-12-26T14:30:00+08:00';

describe('rl:* 命令（集成）', () => {
  let db: Db;
  let tmpDir: string;
  let snapshotPath: string;
  let out: string[];
  let err: string[];
  let exitCodes: number[];

  beforeAll(() => {
    db = createDb(TEST_DATABASE_URL);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-cli-int-'));
    snapshotPath = path.join(tmpDir, 'latest.json');
  });

  beforeEach(async () => {
    await clearTables(db);
    out = [];
    err = [];
    exitCodes = [];
  });

  afterAll(async () => {
    await db.$disconnect();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function run(...args: string[]): Promise<void> {
    const program = new Command();
    program.exitOverride();
    registerRlCommands(program, () => ({
      db,
      snapshotPath,
      now: () => NOW,
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      setExitCode: (code) => exitCodes.push(code),
    }));
    await program.parseAsync(args, { from: 'user' });
  }

  it('rl:account add：新增账号，提示调度默认关闭', async () => {
    await run('rl:account', 'add', 'talents_ai');

    expect(out).toEqual(['已绑定账号：TalentsAI（talents_ai）/main，已启用，调度默认关闭']);
    expect(await db.rlAccount.findMany()).toMatchObject([{ site: 'talents_ai', account: 'main' }]);
    expect(exitCodes).toEqual([]);
  });

  it('rl:account add 非法平台代码：报错并失败退出，不写库', async () => {
    await run('rl:account', 'add', 'linkedin');

    expect(err).toHaveLength(1);
    expect(err[0]).toContain('未知的平台代码');
    expect(await db.rlAccount.count()).toBe(0);
    expect(exitCodes).toEqual([1]);
  });

  it('rl:account list：按平台列出账号与各栏目状态', async () => {
    await run('rl:account', 'add', 'siriser');
    await run('rl:account', 'add', 'talents_ai');
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T1430, items: [makeRlProjectItem({ id: 'A' })] }),
    );
    await ingestRlBatch(db, makeRlFailedBatch('notices', 'login_required', { checkedAt: T1430 }));
    out = [];

    await run('rl:account', 'list');

    expect(out).toEqual([
      'TalentsAI（talents_ai）/main  已启用  调度关  已暂停：login_required',
      '  项目  ok/complete  检查 2026-12-26 14:30  成功 2026-12-26 14:30',
      '  通知  login_required/none  检查 2026-12-26 14:30  成功 从未',
      '晓天睿士（siriser）/main  已启用  调度关',
    ]);
  });

  it('rl:account list 没有账号时给出新增提示', async () => {
    await run('rl:account', 'list');

    expect(out).toEqual(['尚未绑定任何账号。新增：pnpm cli rl:account add <site> [account]']);
  });

  it('rl:export：导出快照并提示位置', async () => {
    await run('rl:account', 'add', 'talents_ai');
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T1430, items: [makeRlProjectItem({ id: 'A' })] }),
    );
    out = [];

    await run('rl:export');

    expect(out).toEqual([`快照已导出：${snapshotPath}`]);
    expect(fs.existsSync(snapshotPath)).toBe(true);
  });

  it('rl:export：已有更新的快照时不覆盖并如实提示', async () => {
    await run('rl:account', 'add', 'talents_ai');
    await run('rl:export');
    out = [];

    // 用更早的“现在”再导一次
    const program = new Command();
    program.exitOverride();
    registerRlCommands(program, () => ({
      db,
      snapshotPath,
      now: () => new Date('2026-12-26T14:00:00+08:00'),
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      setExitCode: (code) => exitCodes.push(code),
    }));
    await program.parseAsync(['rl:export'], { from: 'user' });

    expect(out).toEqual(['未导出：已有快照比本次结果更新']);
  });

  it('rl:login --wait [秒]：不靠回车，按给定时限等登录；不给秒数用默认 10 分钟', async () => {
    const runLogin = vi.fn(async () => ({ outcome: 'logged_in' as const, bound: true, lines: ['TalentsAI/main 已登录'] }));
    const register = () => {
      const program = new Command();
      program.exitOverride();
      registerRlCommands(program, () => ({
        db,
        snapshotPath,
        now: () => NOW,
        out: (line) => out.push(line),
        err: (line) => err.push(line),
        setExitCode: (code) => exitCodes.push(code),
        createBrowser: () => ({}) as RlBrowserManager,
        getAdapter: () => null,
        runLogin,
      }));
      return program;
    };
    out = [];

    await register().parseAsync(['rl:login', 'talents_ai', '--wait', '90'], { from: 'user' });
    await register().parseAsync(['rl:login', 'talents_ai', 'second', '--wait'], { from: 'user' });

    expect(runLogin).toHaveBeenNthCalledWith(1, expect.anything(), 'talents_ai', 'main', {
      waitForLogin: { timeoutMs: 90_000 },
    });
    expect(runLogin).toHaveBeenNthCalledWith(2, expect.anything(), 'talents_ai', 'second', {
      waitForLogin: { timeoutMs: 600_000 },
    });
    expect(out).toEqual(['TalentsAI/main 已登录', 'TalentsAI/main 已登录']);
    expect(exitCodes).toEqual([]);
  });

  it('rl:login --wait 不是数字：报错并失败退出', async () => {
    out = [];
    err = [];
    exitCodes = [];
    const program = new Command();
    program.exitOverride();
    registerRlCommands(program, () => ({
      db,
      snapshotPath,
      now: () => NOW,
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      setExitCode: (code) => exitCodes.push(code),
    }));

    await program.parseAsync(['rl:login', 'talents_ai', '--wait', 'soon'], { from: 'user' });

    expect(err[0]).toContain('秒');
    expect(exitCodes).toEqual([1]);
  });

  it('rl:report：输出报告；非法视图报错并失败退出', async () => {
    await run('rl:account', 'add', 'talents_ai');
    await run('rl:export');
    out = [];

    await run('rl:report', 'health');

    expect(out[0]).toBe('RL 监测快照 · 生成于 2026-12-26 14:35 · 事件自 2026-12-20 00:00 起');
    expect(out[1]).toBe('视图 health');

    await run('rl:report', 'everything');

    expect(err[0]).toContain('view');
    expect(exitCodes).toEqual([1]);
  });
});
