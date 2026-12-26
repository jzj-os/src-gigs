import type { RlMonitorTrigger } from '@os/core';
import { describe, expect, it } from 'vitest';

import {
  hourInShanghai,
  isWithinRlWindow,
  selectRlAccounts,
  type RlPlanAccount,
} from './rl-monitor-plan';

// 10-rl-monitor.md「每轮流程」：建议阶段 1 每 15 分钟、阶段 2 每小时、阶段 3 每日一次，
// 默认上海时间 08:00–23:00；支持随时手动检查；限流无明确提示先退避一小时；
// 身份无法确认时不采集。休眠或浏览器关闭期间错过的检查，恢复后每个到期账号补查一次。
// 2026-12-26 14:00 上海时间
const NOW = new Date('2026-12-26T14:00:00+08:00');
const shanghai = (iso: string) => new Date(iso);

function account(overrides: Partial<RlPlanAccount> & { site: string }): RlPlanAccount {
  return {
    id: `id-${overrides.site}-${overrides.account ?? 'main'}`,
    account: 'main',
    enabled: true,
    scheduleEnabled: true,
    pausedReason: null,
    backoffUntil: null,
    channelStates: [],
    ...overrides,
  };
}

const attempted = (iso: string | null) => (iso === null ? [] : [{ lastAttemptAt: shanghai(iso) }]);
const reasons = (selection: ReturnType<typeof selectRlAccounts>) =>
  selection.skipped.map((entry) => `${entry.account.site}:${entry.reason}`);
const dueSites = (selection: ReturnType<typeof selectRlAccounts>) =>
  selection.due.map((entry) => entry.account);

describe('检查时段（上海时间 08:00–23:00）', () => {
  it.each([
    ['2026-12-26T07:59:00+08:00', 7, false],
    ['2026-12-26T08:00:00+08:00', 8, true],
    ['2026-12-26T22:59:59+08:00', 22, true],
    ['2026-12-26T23:00:00+08:00', 23, false],
    ['2026-12-26T16:30:00Z', 0, false], // 次日 00:30 上海时间
  ])('%s → 上海 %s 点，时段内 %s', (iso, hour, within) => {
    expect(hourInShanghai(shanghai(iso))).toBe(hour);
    expect(isWithinRlWindow(shanghai(iso))).toBe(within);
  });
});

describe('selectRlAccounts（调度触发）', () => {
  const schedule = (accounts: readonly RlPlanAccount[]) =>
    selectRlAccounts(accounts, { trigger: 'schedule', now: NOW });

  it('从未检查过，或上次尝试已超过该站点的间隔：到期', () => {
    const selection = schedule([
      account({ site: 'talents_ai', channelStates: attempted(null) }),
      account({
        site: 'talents_ai',
        account: 'second',
        channelStates: attempted('2026-12-26T13:44:59+08:00'),
      }),
    ]);

    expect(dueSites(selection)).toEqual(['main', 'second']);
  });

  it('还在间隔内（留 1 分钟宽限后仍未到）：不到期（阶段 1 每 15 分钟，阶段 2 每小时）', () => {
    const selection = schedule([
      account({ site: 'talents_ai', channelStates: attempted('2026-12-26T13:47:00+08:00') }),
      account({ site: 'yanyun', channelStates: attempted('2026-12-26T13:30:00+08:00') }),
    ]);

    expect(selection.due).toEqual([]);
    expect(reasons(selection)).toEqual(['talents_ai:not_due', 'yanyun:not_due']);
  });

  it('任一栏目刚检查过就算本轮已查：不会重复访问', () => {
    const selection = schedule([
      account({
        site: 'talents_ai',
        channelStates: [
          ...attempted('2026-12-26T12:00:00+08:00'),
          ...attempted('2026-12-26T13:50:00+08:00'),
        ],
      }),
    ]);

    expect(reasons(selection)).toEqual(['talents_ai:not_due']);
  });

  it('刚好到间隔（cron 抖动的秒级误差在 1 分钟宽限内）：到期，不会白等一整轮', () => {
    const selection = schedule([
      account({ site: 'talents_ai', channelStates: attempted('2026-12-26T13:45:10+08:00') }),
    ]);

    expect(selection.due).toHaveLength(1);
  });

  it('时段外不检查', () => {
    const selection = selectRlAccounts([account({ site: 'talents_ai' })], {
      trigger: 'schedule',
      now: shanghai('2026-12-26T23:30:00+08:00'),
    });

    expect(reasons(selection)).toEqual(['talents_ai:outside_window']);
  });

  it('未开启调度、或未启用的账号不参与调度', () => {
    const selection = schedule([
      account({ site: 'talents_ai', scheduleEnabled: false }),
      account({ site: 'siriser', enabled: false }),
    ]);

    expect(selection.due).toEqual([]);
    expect(reasons(selection)).toEqual(['talents_ai:schedule_off', 'siriser:disabled']);
  });
});

describe('selectRlAccounts（退避、身份暂停、手动检查）', () => {
  it.each(['schedule', 'manual', 'cli'] as const)(
    '%s 触发：限流退避期内不检查，退避到期后恢复',
    (trigger) => {
      const backing = account({
        site: 'talents_ai',
        backoffUntil: shanghai('2026-12-26T14:30:00+08:00'),
      });
      const recovered = account({
        site: 'talents_ai',
        backoffUntil: shanghai('2026-12-26T13:59:59+08:00'),
      });

      expect(reasons(selectRlAccounts([backing], { trigger, now: NOW }))).toEqual([
        'talents_ai:backoff',
      ]);
      expect(selectRlAccounts([recovered], { trigger, now: NOW }).due).toHaveLength(1);
    },
  );

  it.each(['schedule', 'manual', 'cli'] as const)(
    '%s 触发：身份无法确认而暂停的账号不采集',
    (trigger) => {
      const paused = account({ site: 'talents_ai', pausedReason: 'identity_unknown' });

      expect(reasons(selectRlAccounts([paused], { trigger, now: NOW }))).toEqual([
        'talents_ai:identity_paused',
      ]);
    },
  );

  it('登录失效暂停的账号仍要检查：登录后靠检查发现并解除暂停', () => {
    const paused = account({ site: 'talents_ai', pausedReason: 'login_required' });

    expect(selectRlAccounts([paused], { trigger: 'schedule', now: NOW }).due).toHaveLength(1);
  });

  it.each(['manual', 'cli'] as const)(
    '%s 触发：不受时段与间隔限制，也不要求开启调度',
    (trigger) => {
      const selection = selectRlAccounts(
        [
          account({
            site: 'talents_ai',
            scheduleEnabled: false,
            channelStates: attempted('2026-12-26T13:59:30+08:00'),
          }),
        ],
        { trigger, now: shanghai('2026-12-26T03:00:00+08:00') },
      );

      expect(selection.due).toHaveLength(1);
    },
  );

  it('手动检查可指定站点，或站点 + 账号（登录后只重查该站）', () => {
    const accounts = [
      account({ site: 'talents_ai' }),
      account({ site: 'talents_ai', account: 'second' }),
      account({ site: 'siriser' }),
    ];

    expect(
      dueSites(selectRlAccounts(accounts, { trigger: 'manual', now: NOW, site: 'talents_ai' })),
    ).toEqual(['main', 'second']);
    expect(
      dueSites(
        selectRlAccounts(accounts, {
          trigger: 'cli',
          now: NOW,
          site: 'talents_ai',
          account: 'second',
        }),
      ),
    ).toEqual(['second']);
  });

  it('未启用的账号在任何触发方式下都不检查', () => {
    const selection = selectRlAccounts([account({ site: 'talents_ai', enabled: false })], {
      trigger: 'cli',
      now: NOW,
    });

    expect(reasons(selection)).toEqual(['talents_ai:disabled']);
  });

  it('结果按平台交付顺序、再按账号别名排列', () => {
    const selection = selectRlAccounts(
      [
        account({ site: 'langhui' }),
        account({ site: 'talents_ai', account: 'zeta' }),
        account({ site: 'talents_ai', account: 'alpha' }),
      ],
      { trigger: 'manual', now: NOW },
    );

    expect(dueSites(selection)).toEqual(['alpha', 'zeta', 'main']);
  });
});

export type { RlMonitorTrigger };
