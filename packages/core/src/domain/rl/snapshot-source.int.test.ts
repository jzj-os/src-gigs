import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadSnapshotFile, parseSnapshotText, RL_MAX_SNAPSHOT_BYTES } from './snapshot-source';

// 10-rl-monitor.md「只读 MCP 契约 v1」：从磁盘读取快照。读不到一律 unavailable，
// 信息里不带路径或系统错误细节。纯解析逻辑见 snapshot-source.test.ts。
const EXAMPLE = new URL('../../../../../docs/design/rl-v1.example.json', import.meta.url);

const UNAVAILABLE = {
  ok: false,
  status: 'unavailable',
  message: '快照不可用：采集器尚未导出，或文件不可读',
};

describe('loadSnapshotFile（集成）', () => {
  let tmpDir: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-mcp-source-'));
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('读取样例文件成功', async () => {
    const filePath = path.join(tmpDir, 'latest.json');
    fs.copyFileSync(EXAMPLE, filePath);

    const loaded = await loadSnapshotFile(filePath);

    expect(loaded.ok).toBe(true);
  });

  it.each([
    ['文件不存在', (dir: string) => path.join(dir, 'missing.json')],
    ['路径是目录', (dir: string) => dir],
  ])('%s：返回 unavailable，信息不含路径', async (_label, targetOf) => {
    const target = targetOf(tmpDir);

    const loaded = await loadSnapshotFile(target);

    expect(loaded).toEqual(UNAVAILABLE);
    expect(JSON.stringify(loaded)).not.toContain(tmpDir);
  });

  it('损坏的文件：invalid_snapshot，信息不含文件内容', async () => {
    const filePath = path.join(tmpDir, 'broken.json');
    fs.writeFileSync(filePath, '{"schemaVersion":1,"secret":"do-not-leak"');

    const loaded = await loadSnapshotFile(filePath);

    expect(loaded).toEqual({
      ok: false,
      status: 'invalid_snapshot',
      message: '快照结构与契约 v1 不符',
    });
    expect(JSON.stringify(loaded)).not.toContain('do-not-leak');
  });

  it('按字节计超过上限的文件：即使字符数不超限、结构合法，也按无效结构处理', async () => {
    // 两个平台各一条通知栏目、各 1500 条 500 字的中文标题：约 168 万字符（不到上限），
    // 但约 468 万字节（超过 4 MiB）。结构本身合法。
    const channelOf = (site: string, count: number) => ({
      site,
      account: 'main',
      channel: 'notices',
      scope: 'all-v1',
      checkedAt: '2026-12-26T14:30:00+08:00',
      lastSuccessAt: '2026-12-26T14:30:00+08:00',
      status: 'ok',
      coverage: 'complete',
      items: Array.from({ length: count }, (_, index) => ({
        id: `n-${index}`,
        title: '长'.repeat(500),
        url: null,
        unread: true,
      })),
    });
    const buildText = (count: number): string =>
      JSON.stringify({
        schemaVersion: 1,
        generatedAt: '2026-12-26T14:30:00+08:00',
        historyFrom: '2026-12-20T00:00:00+08:00',
        channels: [channelOf('talents_ai', count), channelOf('siriser', count)],
        events: [],
      });

    // 对照：同样的结构、条目少一些时是合法的——证明下面被拒是因为体积，不是结构
    expect(parseSnapshotText(buildText(100))).toMatchObject({ ok: true });

    const text = buildText(1500);
    expect(text.length).toBeLessThan(RL_MAX_SNAPSHOT_BYTES);
    expect(Buffer.byteLength(text, 'utf8')).toBeGreaterThan(RL_MAX_SNAPSHOT_BYTES);
    const filePath = path.join(tmpDir, 'wide.json');
    fs.writeFileSync(filePath, text);

    const loaded = await loadSnapshotFile(filePath);

    expect(loaded).toMatchObject({ ok: false, status: 'invalid_snapshot' });
  });
});
