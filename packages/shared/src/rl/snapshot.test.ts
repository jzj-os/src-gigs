import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { isCompleteSuccess, RlSnapshotHeaderSchema, RlSnapshotSchema } from './snapshot';

// 10-rl-monitor.md「只读 MCP 契约 v1」：双站合成样例必须通过快照契约，
// 损坏或超范围的文件必须被拒绝（MCP 据此返回 invalid_snapshot）。
const EXAMPLE_URL = new URL('../../../../docs/design/rl-v1.example.json', import.meta.url);

// 样例中的栏目顺序：0/1 = talents_ai 项目/通知，2/3 = siriser 项目/通知
const TALENTS_PROJECTS = 0;
const TALENTS_NOTICES = 1;

// 测试里把样例当作可任意改写的 JSON 结构
type Json = Record<string, unknown>;
type Example = { channels: Json[]; events: Json[]; [key: string]: unknown };

function loadExample(): Example {
  return JSON.parse(fs.readFileSync(EXAMPLE_URL, 'utf8')) as Example;
}

function failMissing(kind: string, index: number): never {
  throw new Error(`样例缺少${kind} #${index}`);
}

/** 返回修改后的样例副本；不修改原对象（AGENTS.md §4 不可变） */
function withExample(mutate: (copy: Example) => void): unknown {
  const copy = structuredClone(loadExample());
  mutate(copy);
  return copy;
}

/** 返回把某个栏目整体替换后的样例副本 */
function withChannel(index: number, next: (current: Json) => Json): unknown {
  return withExample((s) => {
    const current = s.channels[index] ?? failMissing('栏目', index);
    s.channels[index] = next(current);
  });
}

function succeeds(snapshot: unknown): boolean {
  return RlSnapshotSchema.safeParse(snapshot).success;
}

describe('RlSnapshotSchema（快照契约 v1）', () => {
  it('docs/design/rl-v1.example.json 通过校验', () => {
    expect(succeeds(loadExample())).toBe(true);
  });

  it('样例解析为强类型快照：4 个栏目、2 个事件', () => {
    const parsed = RlSnapshotSchema.parse(loadExample());

    expect(parsed.channels).toHaveLength(4);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.channels[TALENTS_PROJECTS]).toMatchObject({
      site: 'talents_ai',
      channel: 'projects',
      status: 'ok',
      coverage: 'complete',
    });
  });

  it('未登录（无条目、从未成功）与成功空列表都是合法栏目', () => {
    const notLoggedIn = withChannel(TALENTS_PROJECTS, (c) => ({
      ...c,
      status: 'login_required',
      coverage: 'none',
      lastSuccessAt: null,
      items: [],
    }));
    const emptySuccess = withChannel(TALENTS_PROJECTS, (c) => ({ ...c, items: [] }));

    expect(succeeds(notLoggedIn)).toBe(true);
    expect(succeeds(emptySuccess)).toBe(true);
  });

  it.each<[string, () => unknown]>([
    ['未知顶层字段', () => withExample((s) => void (s.extra = 'x'))],
    ['未知栏目字段', () => withChannel(TALENTS_PROJECTS, (c) => ({ ...c, cookie: 'c' }))],
    [
      '通知栏目里混入项目条目',
      () =>
        withChannel(TALENTS_NOTICES, (c) => ({
          ...c,
          items: [
            { id: 'x', title: 'x', url: null, state: 'open', rawState: null, deadline: null },
          ],
        })),
    ],
    [
      '时间不含时区',
      () => withChannel(TALENTS_PROJECTS, (c) => ({ ...c, checkedAt: '2026-12-26T14:30:00' })),
    ],
    ['账号别名含路径字符', () => withChannel(TALENTS_PROJECTS, (c) => ({ ...c, account: '../x' }))],
    [
      '条目链接不是 http(s)',
      () =>
        withChannel(TALENTS_PROJECTS, (c) => ({
          ...c,
          items: [
            {
              id: 'x',
              title: 'x',
              url: 'javascript:alert(1)',
              state: null,
              rawState: null,
              deadline: null,
            },
          ],
        })),
    ],
    [
      'status=ok 但 coverage 不是 complete',
      () => withChannel(TALENTS_PROJECTS, (c) => ({ ...c, coverage: 'partial' })),
    ],
    [
      'status=ok 但 lastSuccessAt 为空',
      () => withChannel(TALENTS_PROJECTS, (c) => ({ ...c, lastSuccessAt: null })),
    ],
    [
      '标题含换行',
      () =>
        withChannel(TALENTS_PROJECTS, (c) => ({
          ...c,
          items: [
            {
              id: 'x',
              title: '示例\n项目',
              url: null,
              state: null,
              rawState: null,
              deadline: null,
            },
          ],
        })),
    ],
    [
      '标题含终端控制字符',
      () =>
        withChannel(TALENTS_PROJECTS, (c) => ({
          ...c,
          items: [
            {
              id: 'x',
              title: '示例\x1b[31m项目',
              url: null,
              state: null,
              rawState: null,
              deadline: null,
            },
          ],
        })),
    ],
    [
      '状态原文含控制字符',
      () =>
        withChannel(TALENTS_PROJECTS, (c) => ({
          ...c,
          items: [
            {
              id: 'x',
              title: '示例项目',
              url: null,
              state: null,
              rawState: '可报名\u0085',
              deadline: null,
            },
          ],
        })),
    ],
    [
      '同一栏目出现两次',
      () =>
        withExample((s) => {
          const first = s.channels[TALENTS_PROJECTS] ?? failMissing('栏目', TALENTS_PROJECTS);
          s.channels.push(structuredClone(first));
        }),
    ],
    [
      '事件 eventId 重复',
      () =>
        withExample((s) => {
          const first = s.events[0] ?? failMissing('事件', 0);
          const second = s.events[1] ?? failMissing('事件', 1);
          s.events[1] = { ...second, eventId: first.eventId };
        }),
    ],
  ])('无效结构被拒绝：%s', (_label, build) => {
    expect(succeeds(build())).toBe(false);
  });
});

describe('isCompleteSuccess', () => {
  it.each([
    ['ok', 'complete', true],
    ['ok', 'partial', false],
    ['partial', 'partial', false],
    ['login_required', 'none', false],
  ] as const)('%s + %s → %s', (status, coverage, expected) => {
    expect(isCompleteSuccess(status, coverage)).toBe(expected);
  });
});

describe('RlSnapshotHeaderSchema（版本头）', () => {
  it.each([
    ['版本号为数字', { schemaVersion: 1 }, 1],
    ['缺少版本号', { generatedAt: '2026-12-26T14:30:00+08:00' }, undefined],
    ['版本号类型错误', { schemaVersion: '1' }, '1'],
  ] as const)('%s：只取 schemaVersion，其余字段不校验', (_label, input, expected) => {
    expect(RlSnapshotHeaderSchema.parse(input).schemaVersion).toBe(expected);
  });

  it('顶层不是对象时校验失败', () => {
    expect(RlSnapshotHeaderSchema.safeParse([1, 2]).success).toBe(false);
  });
});
