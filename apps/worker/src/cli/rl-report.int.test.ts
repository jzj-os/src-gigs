import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readRlReport } from './rl-report';

// 10-rl-monitor.md：`pnpm cli rl:report` 读取快照文件并输出报告；读不到时如实报失败。
const EXAMPLE = new URL('../../../../docs/design/rl-v1.example.json', import.meta.url);
const NOW = new Date('2026-12-26T14:30:00+08:00');

describe('readRlReport（集成）', () => {
  let tmpDir: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-report-int-'));
    fs.copyFileSync(EXAMPLE, path.join(tmpDir, 'latest.json'));
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('读取快照并输出 overview 报告', async () => {
    const report = await readRlReport(path.join(tmpDir, 'latest.json'), { view: 'overview' }, NOW);

    expect(report.split('\n')[0]).toBe(
      'RL 监测快照 · 生成于 2026-12-26 14:30 · 事件自 2026-12-20 00:00 起',
    );
    expect(report).toContain('晓天睿士/main');
  });

  it('快照文件不存在：报告说明失败，不含路径', async () => {
    const report = await readRlReport(path.join(tmpDir, 'missing.json'), { view: 'overview' }, NOW);

    expect(report).toBe('查询失败（unavailable）：快照不可用：采集器尚未导出，或文件不可读');
    expect(report).not.toContain(tmpDir);
  });
});
