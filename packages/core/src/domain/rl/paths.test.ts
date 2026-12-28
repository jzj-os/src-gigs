import { describe, expect, it } from 'vitest';

import { defaultRlSnapshotPath } from './paths';

// 10-rl-monitor.md「部署与跨机边界」：本机每批结束原子替换
// ~/Library/Application Support/RLMonitor/latest.json；mini 通过 RL_MONITOR_SNAPSHOT
// 指向同步来的副本 ~/.local/share/rl-monitor/latest.json。
describe('defaultRlSnapshotPath', () => {
  it('macOS：Application Support/RLMonitor/latest.json', () => {
    expect(defaultRlSnapshotPath({ platform: 'darwin', homedir: '/users/me' })).toBe(
      '/users/me/Library/Application Support/RLMonitor/latest.json',
    );
  });

  it('其他系统：XDG 数据目录下的 rl-monitor/latest.json', () => {
    expect(defaultRlSnapshotPath({ platform: 'linux', homedir: '/home/me' })).toBe(
      '/home/me/.local/share/rl-monitor/latest.json',
    );
    expect(
      defaultRlSnapshotPath({
        platform: 'linux',
        homedir: '/home/me',
        xdgDataHome: '/data/me',
      }),
    ).toBe('/data/me/rl-monitor/latest.json');
  });

  it('空串的 XDG 目录按未设置处理', () => {
    expect(defaultRlSnapshotPath({ platform: 'linux', homedir: '/home/me', xdgDataHome: '' })).toBe(
      '/home/me/.local/share/rl-monitor/latest.json',
    );
  });
});
