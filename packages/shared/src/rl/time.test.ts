import { describe, expect, it } from 'vitest';

import { shanghaiDayStart, shanghaiHistoryFrom, shanghaiIso } from './time';

// 10-rl-monitor.md：changes 省略 since 取上海当日零点；快照导出最近 7 天事件，
// historyFrom 为上海 6 天前的零点（样例：12-26 14:30 → 12-20 00:00）。
describe('RL 时间工具（Asia/Shanghai）', () => {
  it.each<[string, string, string]>([
    ['当日午后', '2026-12-26T14:30:00+08:00', '2026-12-26T00:00:00+08:00'],
    ['当日零点本身', '2026-12-26T00:00:00+08:00', '2026-12-26T00:00:00+08:00'],
    ['前一日最后一秒', '2026-12-25T23:59:59+08:00', '2026-12-25T00:00:00+08:00'],
    ['UTC 时间落在上海次日凌晨', '2026-12-25T17:30:00Z', '2026-12-26T00:00:00+08:00'],
  ])('shanghaiDayStart：%s → %s', (_label, input, expected) => {
    expect(shanghaiDayStart(new Date(input)).getTime()).toBe(new Date(expected).getTime());
  });

  it('shanghaiHistoryFrom：当日零点再往前 6 天（覆盖最近 7 个自然日）', () => {
    const from = shanghaiHistoryFrom(new Date('2026-12-26T14:30:00+08:00'));

    expect(from.getTime()).toBe(new Date('2026-12-20T00:00:00+08:00').getTime());
  });

  it('shanghaiIso：以 +08:00 偏移输出，秒级精度', () => {
    expect(shanghaiIso(new Date('2026-12-26T06:30:00.456Z'))).toBe('2026-12-26T14:30:00+08:00');
  });

  it('shanghaiIso 输出可被快照契约的含时区时间规则接受', () => {
    const iso = shanghaiIso(new Date('2026-12-31T18:05:09Z'));

    expect(iso).toBe('2027-01-01T02:05:09+08:00');
  });
});
