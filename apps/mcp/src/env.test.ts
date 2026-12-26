import { AppError } from '@os/core/rl';
import { describe, expect, it } from 'vitest';

import { loadMcpEnv } from './env';

// 10-rl-monitor.md「只读 MCP 契约 v1」：快照路径从部署环境 RL_MONITOR_SNAPSHOT 读取。
// 错误信息只出现变量名，不出现路径值（AGENTS.md §5：路径与凭据不进日志和报错）。
describe('loadMcpEnv', () => {
  it('相对路径被拒绝，错误信息不含路径值', () => {
    try {
      loadMcpEnv({ RL_MONITOR_SNAPSHOT: 'secret-place/latest.json' });
      expect.unreachable('应当抛错');
    } catch (error) {
      const message = (error as AppError).message;
      expect(message).toContain('RL_MONITOR_SNAPSHOT');
      expect(message).not.toContain('secret-place');
    }
  });

  it('未设置 RL_MONITOR_NOW 时使用真实时钟', () => {
    const env = loadMcpEnv({ RL_MONITOR_SNAPSHOT: '/tmp/rl/latest.json' });

    expect(env.snapshotPath).toBe('/tmp/rl/latest.json');
    expect(Math.abs(env.now().getTime() - Date.now())).toBeLessThan(5000);
  });

  it('RL_MONITOR_NOW 固定时钟（测试与排障用），每次调用返回同一时刻', () => {
    const env = loadMcpEnv({
      RL_MONITOR_SNAPSHOT: '/tmp/rl/latest.json',
      RL_MONITOR_NOW: '2026-12-26T14:30:00+08:00',
    });

    const expected = new Date('2026-12-26T14:30:00+08:00').getTime();
    expect(env.now().getTime()).toBe(expected);
    expect(env.now().getTime()).toBe(expected);
  });

  it.each([
    ['NOW 不含时区', '2026-12-26T14:30:00'],
    ['NOW 不是时间', 'now'],
  ])('非法 RL_MONITOR_NOW 被拒绝：%s', (_label, value) => {
    expect(() =>
      loadMcpEnv({ RL_MONITOR_SNAPSHOT: '/tmp/rl/latest.json', RL_MONITOR_NOW: value }),
    ).toThrow(AppError);
  });

  // 10-rl-monitor.md「部署与跨机边界」：同机直接读默认路径；跨机用 RL_MONITOR_SNAPSHOT 指向副本。
  describe('RL_MONITOR_SNAPSHOT 未设置时', () => {
    const HOST = { platform: 'darwin', homedir: '/users/me' } as const;

    it('取平台默认路径（本机模式无需额外配置）', () => {
      const env = loadMcpEnv({}, HOST);

      expect(env.snapshotPath).toBe('/users/me/Library/Application Support/RLMonitor/latest.json');
    });

    it('显式设置时优先使用给定路径', () => {
      const env = loadMcpEnv(
        { RL_MONITOR_SNAPSHOT: '/home/me/.local/share/rl-monitor/latest.json' },
        HOST,
      );

      expect(env.snapshotPath).toBe('/home/me/.local/share/rl-monitor/latest.json');
    });
  });
});
