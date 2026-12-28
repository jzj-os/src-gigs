import { createLogger } from '@os/core';
import { describe, expect, it, vi } from 'vitest';

import { createLocalNotifier, loginReminderText, type RunCommand } from './rl-notify';

// 10-rl-monitor.md「每轮流程和人工登录」：看到登录页时发一次
// 「平台 · 浏览器 · 账号别名 · 去登录」提醒。本机用系统通知弹出；
// 弹不出（没有权限、不是 macOS、超时）只记日志，绝不影响采集本身。

describe('loginReminderText', () => {
  it('平台 · 浏览器 · 账号别名 · 去登录', () => {
    expect(loginReminderText('siriser', 'main')).toBe('晓天睿士 · Chrome · main · 去登录');
    expect(loginReminderText('vendetech', 'zeta')).toBe('文德数慧 · Edge · zeta · 去登录');
    expect(loginReminderText('unknown-site', 'main')).toBe('unknown-site · Chrome · main · 去登录');
  });
});

describe('createLocalNotifier', () => {
  const log = createLogger('rl-notify-test', { level: 'silent' });
  // 系统通知是 macOS 专属能力：用例显式声明所在系统，结果不随跑测试的机器变化
  const MACOS = 'darwin' as const;

  it('用 osascript 弹系统通知，标题固定，正文是提醒文字', async () => {
    const run = vi.fn<RunCommand>(async () => undefined);
    const notify = createLocalNotifier({ log, run, hostPlatform: MACOS });

    await notify('晓天睿士 · Chrome · main · 去登录');

    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0]).toBe('osascript');
    expect(run.mock.calls[0]?.[1]).toEqual([
      '-e',
      'display notification "晓天睿士 · Chrome · main · 去登录" with title "RL 监测（战机哨）"',
    ]);
  });

  it('正文里的引号和反斜杠转义后再交给 AppleScript', async () => {
    const run = vi.fn<RunCommand>(async () => undefined);
    const notify = createLocalNotifier({ log, run, hostPlatform: MACOS });

    await notify('带 "引号" 和 \\ 反斜杠');

    expect(run.mock.calls[0]?.[1]?.[1]).toBe(
      'display notification "带 \\"引号\\" 和 \\\\ 反斜杠" with title "RL 监测（战机哨）"',
    );
  });

  it('弹不出来（报错）只记日志，不抛出', async () => {
    const run = vi.fn<RunCommand>(async () => {
      throw new Error('not authorized');
    });
    const warn = vi.fn();
    const notify = createLocalNotifier({ log: { ...log, warn }, run, hostPlatform: MACOS });

    await expect(notify('x')).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('不在 macOS 上（如 Linux 的 CI 或服务器）：不弹通知，也不报错', async () => {
    const run = vi.fn<RunCommand>(async () => undefined);
    const warn = vi.fn();
    const notify = createLocalNotifier({ log: { ...log, warn }, run, hostPlatform: 'linux' });

    await expect(notify('晓天睿士 · Chrome · main · 去登录')).resolves.toBeUndefined();

    expect(run).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('开关关闭时什么都不做', async () => {
    const run = vi.fn<RunCommand>(async () => undefined);
    const notify = createLocalNotifier({ log, run, enabled: false, hostPlatform: MACOS });

    await notify('x');

    expect(run).not.toHaveBeenCalled();
  });
});
