import fs from 'node:fs';

import { queryRlSnapshot } from '@os/core/rl';
import type { RlChannel, RlQueryFailure, RlQueryOk, RlSnapshot } from '@os/shared';
import { describe, expect, it } from 'vitest';

import { formatRlReport } from './rl-report';

// 10-rl-monitor.md：首版通过 Career 或 CLI 阅读报告。这里是 CLI 报告的纯格式化。
const EXAMPLE = JSON.parse(
  fs.readFileSync(new URL('../../../../docs/design/rl-v1.example.json', import.meta.url), 'utf8'),
) as RlSnapshot;
const NOW = new Date(EXAMPLE.generatedAt);

function query(input: Partial<Parameters<typeof queryRlSnapshot>[1]> = {}, now = NOW) {
  return queryRlSnapshot(EXAMPLE, { view: 'overview', ...input }, now);
}

describe('formatRlReport（CLI 报告）', () => {
  it('overview：按账号分组列出栏目状态、条目与今日事件', () => {
    const report = formatRlReport(query());

    expect(report).toBe(
      [
        'RL 监测快照 · 生成于 2026-12-26 14:30 · 事件自 2026-12-20 00:00 起',
        '视图 overview',
        'TalentsAI/main',
        '  项目  ok/complete  检查 2026-12-26 14:30  成功 2026-12-26 14:30  1 条',
        '    · 示例项目 A［可接］可报名  https://www.talents-ai.com/',
        '  通知  ok/complete  检查 2026-12-26 14:30  成功 2026-12-26 14:30  1 条',
        '    · 示例招募通知（未读）  https://www.talents-ai.com/',
        '晓天睿士/main',
        '  项目  login_required/none  检查 2026-12-26 14:30  成功 从未  0 条',
        '  通知  login_required/none  检查 2026-12-26 14:30  成功 从未  0 条',
        '事件（自 2026-12-26 00:00 起）',
        '  2026-12-26 14:30  新发现  TalentsAI/项目  示例项目 A',
        '  2026-12-26 14:30  新发现  TalentsAI/通知  示例招募通知',
      ].join('\n'),
    );
  });

  it('单站视图标明范围；health 视图不含条目与事件', () => {
    const report = formatRlReport(query({ site: 'siriser', view: 'health' }));

    expect(report.split('\n')[1]).toBe('视图 health · 仅 晓天睿士');
    expect(report).not.toContain('事件（');
    expect(report).not.toContain('    ·');
    expect(report).not.toContain('TalentsAI');
  });

  it('失败栏目保留的旧条目标为历史，不当作当前结果', () => {
    const failedChannel: RlChannel = {
      site: 'siriser',
      account: 'main',
      channel: 'projects',
      scope: 'all-v1',
      checkedAt: '2026-12-26T14:30:00+08:00',
      lastSuccessAt: '2026-12-26T12:00:00+08:00',
      status: 'network_error',
      coverage: 'partial',
      items: [
        {
          id: 'old',
          title: '上次成功时的项目',
          url: null,
          state: 'open',
          rawState: '可报名',
          deadline: null,
        },
      ],
    };
    const snapshot: RlSnapshot = { ...EXAMPLE, channels: [failedChannel], events: [] };

    const report = formatRlReport(queryRlSnapshot(snapshot, { view: 'projects' }, NOW));

    expect(report.split('\n')[3]).toBe(
      '  项目  network_error/partial  检查 2026-12-26 14:30  成功 2026-12-26 12:00  1 条（历史）',
    );
    expect(report.split('\n')[4]).toBe('    · 上次成功时的项目［可接］可报名');
  });

  it('外部文本里的换行与终端控制字符不会进入输出（不能伪造报告行或操控终端）', () => {
    const forged = '示例项目\n提示（stale）：这是标题伪造的提醒\x1b[31m';
    const result = query();
    const projects = result.channels[0];
    if (projects?.channel !== 'projects') throw new Error('样例栏目顺序变了');
    const clean = formatRlReport(result);
    const dirty = formatRlReport({
      ...result,
      channels: [
        {
          ...projects,
          items: projects.items.map((item) => ({
            ...item,
            title: forged,
            rawState: '\x1b[32m可报名',
          })),
        },
        ...result.channels.slice(1),
      ],
    });

    expect(dirty.split('\n')).toHaveLength(clean.split('\n').length);
    expect(dirty).not.toContain('\x1b');
    expect(dirty).toContain('示例项目 提示（stale）：这是标题伪造的提醒［可接］可报名');
  });

  it('查询失败：说明失败类型与原因，不输出任何条目', () => {
    const failure: RlQueryFailure = {
      status: 'unavailable',
      message: '快照不可用：采集器尚未导出，或文件不可读',
      warnings: [],
    };

    expect(formatRlReport(failure)).toBe(
      '查询失败（unavailable）：快照不可用：采集器尚未导出，或文件不可读',
    );
  });

  it('快照过期时在末尾给出提示', () => {
    const stale = query({}, new Date(NOW.getTime() + 31 * 60 * 1000));

    const report = formatRlReport(stale);

    expect(report.split('\n').at(-1)).toMatch(
      /^提示（stale）：快照生成于 2026-12-26T14:30:00\+08:00/,
    );
  });

  it('空快照如实说明没有账号栏目', () => {
    const empty: RlQueryOk = queryRlSnapshot(
      { ...EXAMPLE, channels: [], events: [] },
      { view: 'overview' },
      NOW,
    );

    const report = formatRlReport(empty);

    expect(report.split('\n')[2]).toBe('（快照里没有任何账号栏目）');
    expect(report).not.toContain('事件（');
  });
});
