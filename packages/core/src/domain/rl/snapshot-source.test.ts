import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSnapshotText, RL_MAX_SNAPSHOT_BYTES } from './snapshot-source';

// 10-rl-monitor.md「只读 MCP 契约 v1」：缺文件、无效版本、无效结构分别返回
// unavailable、unsupported_version、invalid_snapshot，不能伪装成功空集；
// 失败信息不透传原始文件内容或异常路径。
const EXAMPLE_URL = new URL('../../../../../docs/design/rl-v1.example.json', import.meta.url);

function exampleText(): string {
  return fs.readFileSync(EXAMPLE_URL, 'utf8');
}

/** 返回改写后的样例文本；replace 必须命中，否则说明样例变了 */
function withExampleText(search: string, replacement: string): string {
  const text = exampleText();
  if (!text.includes(search)) throw new Error(`样例中找不到：${search}`);
  return text.replace(search, replacement);
}

describe('parseSnapshotText', () => {
  it('样例文本解析成功，返回强类型快照', () => {
    const loaded = parseSnapshotText(exampleText());

    expect(loaded.ok).toBe(true);
    if (!loaded.ok) throw new Error('应当解析成功');
    expect(loaded.snapshot.channels).toHaveLength(4);
  });

  it('版本号不是 1：unsupported_version，信息给出实际版本', () => {
    const loaded = parseSnapshotText(withExampleText('"schemaVersion": 1', '"schemaVersion": 2'));

    expect(loaded).toEqual({
      ok: false,
      status: 'unsupported_version',
      message: '不支持的快照版本：2（本工具只支持 1）',
    });
  });

  it.each<[string, string]>([
    ['不是 JSON 的文本', '<<<not json>>>'],
    ['顶层是数组', '[1,2,3]'],
    ['版本号类型错误', '{"schemaVersion":"1","channels":[],"events":[]}'],
    ['缺少版本号', '{"channels":[],"events":[]}'],
    ['结构不符契约（栏目缺 status）', withExampleText('"status": "ok"', '"oops": 1')],
    [
      '含未知字段',
      '{"schemaVersion":1,"generatedAt":"2026-12-26T14:30:00+08:00","historyFrom":"2026-12-20T00:00:00+08:00","channels":[],"events":[],"cookie":"secret"}',
    ],
    ['空文件', ''],
  ])('无效结构返回 invalid_snapshot：%s', (_label, text) => {
    expect(parseSnapshotText(text)).toEqual({
      ok: false,
      status: 'invalid_snapshot',
      message: '快照结构与契约 v1 不符',
    });
  });

  it('失败信息不透传原始内容', () => {
    const loaded = parseSnapshotText('{"token":"abc123","schemaVersion":1}');

    expect(JSON.stringify(loaded)).not.toContain('abc123');
  });

  it('文件超过体量上限：即使结构合法也按 invalid_snapshot 处理', () => {
    const valid =
      '{"schemaVersion":1,"generatedAt":"2026-12-26T14:30:00+08:00",' +
      '"historyFrom":"2026-12-20T00:00:00+08:00","channels":[],"events":[]}';
    const oversized = ' '.repeat(RL_MAX_SNAPSHOT_BYTES) + valid;

    expect(parseSnapshotText(valid)).toMatchObject({ ok: true });
    expect(parseSnapshotText(oversized)).toEqual({
      ok: false,
      status: 'invalid_snapshot',
      message: '快照结构与契约 v1 不符',
    });
  });

  it('畸形输入不会抛出未处理异常', () => {
    expect(() => parseSnapshotText('['.repeat(200_000))).not.toThrow();
    expect(parseSnapshotText('['.repeat(200_000))).toMatchObject({ ok: false });
  });
});
