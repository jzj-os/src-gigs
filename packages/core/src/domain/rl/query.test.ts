import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { RlQueryResultSchema, type QueryRlInput, type RlSnapshot } from '@os/shared';

import { queryRlSnapshot, RL_STALE_AFTER_MS } from './query';

// 10-rl-monitor.md「只读 MCP 契约 v1」：view × site × since 的查询语义。
// 测试时钟取样例的 generatedAt（2026-12-26 14:30 上海时间）。
const EXAMPLE_URL = new URL('../../../../../docs/design/rl-v1.example.json', import.meta.url);
const NOW = new Date('2026-12-26T14:30:00+08:00');
const SHANGHAI_MIDNIGHT = '2026-12-26T00:00:00+08:00';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Example = Mutable<RlSnapshot>;

function loadExample(): Example {
  return structuredClone(JSON.parse(fs.readFileSync(EXAMPLE_URL, 'utf8')) as RlSnapshot);
}

function query(snapshot: RlSnapshot, input: Partial<QueryRlInput> = {}, now: Date = NOW) {
  return queryRlSnapshot(snapshot, { view: 'overview', ...input }, now);
}

function channelKeys(result: ReturnType<typeof queryRlSnapshot>): string[] {
  return result.channels.map((c) => `${c.site}/${c.channel}`);
}

function warningCodes(result: ReturnType<typeof queryRlSnapshot>): string[] {
  return result.warnings.map((w) => w.code);
}

describe('queryRlSnapshot（query_rl 查询）', () => {
  it('overview：返回全部栏目与上海当日事件', () => {
    const result = query(loadExample());

    expect(result).toMatchObject({
      status: 'ok',
      view: 'overview',
      site: null,
      since: SHANGHAI_MIDNIGHT,
      schemaVersion: 1,
      generatedAt: '2026-12-26T14:30:00+08:00',
      historyFrom: '2026-12-20T00:00:00+08:00',
      warnings: [],
    });
    expect(channelKeys(result)).toEqual([
      'talents_ai/projects',
      'talents_ai/notices',
      'siriser/projects',
      'siriser/notices',
    ]);
    expect(result.events.map((e) => e.eventId)).toEqual(['ev-demo-p', 'ev-demo-n']);
  });

  it('按 site 过滤时栏目与事件同时过滤，其他站点零泄漏', () => {
    const bySite = query(loadExample(), { site: 'siriser' });
    const talentsOnly = query(loadExample(), { site: 'talents_ai' });

    expect(channelKeys(bySite)).toEqual(['siriser/projects', 'siriser/notices']);
    expect(bySite.events).toEqual([]);
    expect(JSON.stringify(bySite)).not.toContain('talents_ai');
    expect(JSON.stringify(bySite)).not.toContain('示例项目 A');
    expect(talentsOnly.events.map((e) => e.eventId)).toEqual(['ev-demo-p', 'ev-demo-n']);
  });

  it('只看 TalentsAI 通知：仅示例招募通知，无项目或其他站点', () => {
    const result = query(loadExample(), { view: 'notices', site: 'talents_ai' });

    expect(channelKeys(result)).toEqual(['talents_ai/notices']);
    expect(result.channels[0]?.items.map((item) => item.title)).toEqual(['示例招募通知']);
    expect(result.events.map((e) => e.eventId)).toEqual(['ev-demo-n']);
    expect(JSON.stringify(result)).not.toContain('示例项目 A');
    expect(JSON.stringify(result)).not.toContain('siriser');
  });

  it('projects 视图只给项目栏目及其事件', () => {
    const result = query(loadExample(), { view: 'projects' });

    expect(channelKeys(result)).toEqual(['talents_ai/projects', 'siriser/projects']);
    expect(result.events.map((e) => e.eventId)).toEqual(['ev-demo-p']);
  });

  it('health 视图保留全部栏目状态（含失败记录），去掉条目和事件', () => {
    const result = query(loadExample(), { view: 'health' });

    expect(channelKeys(result)).toHaveLength(4);
    expect(result.channels.every((c) => c.items.length === 0)).toBe(true);
    expect(result.events).toEqual([]);
    expect(result.since).toBeNull();
    expect(result.channels.map((c) => c.status)).toEqual([
      'ok',
      'ok',
      'login_required',
      'login_required',
    ]);
  });

  it('changes 省略 since：取上海当日零点，只给覆盖情况与事件', () => {
    const result = query(loadExample(), { view: 'changes' });

    expect(result.since).toBe(SHANGHAI_MIDNIGHT);
    expect(result.events.map((e) => e.eventId)).toEqual(['ev-demo-p', 'ev-demo-n']);
    expect(result.channels.every((c) => c.items.length === 0)).toBe(true);
    expect(result.channels.map((c) => c.status)).toContain('login_required');
  });

  it('changes 指定 since：含起点，早于起点的事件被排除', () => {
    const inclusive = query(loadExample(), { view: 'changes', since: '2026-12-26T14:30:00+08:00' });
    const exclusive = query(loadExample(), { view: 'changes', since: '2026-12-26T14:30:01+08:00' });

    expect(inclusive.events).toHaveLength(2);
    expect(exclusive.events).toEqual([]);
  });

  it('since 早于 historyFrom：提示 history_truncated', () => {
    const result = query(loadExample(), {
      view: 'changes',
      since: '2026-12-19T23:59:59+08:00',
    });

    expect(warningCodes(result)).toEqual(['history_truncated']);
  });

  it('since 不早于 historyFrom：不提示 history_truncated', () => {
    const result = query(loadExample(), {
      view: 'changes',
      since: '2026-12-20T00:00:00+08:00',
    });

    expect(warningCodes(result)).toEqual([]);
  });

  it(`快照超过检查周期（${RL_STALE_AFTER_MS / 60000} 分钟）未更新：提示 stale`, () => {
    const boundary = new Date(NOW.getTime() + RL_STALE_AFTER_MS);
    const later = new Date(NOW.getTime() + RL_STALE_AFTER_MS + 1000);

    expect(warningCodes(query(loadExample(), {}, boundary))).toEqual([]);
    expect(warningCodes(query(loadExample(), {}, later))).toEqual(['stale']);
  });

  it('检查周期取最密阶段（15 分钟）连续错过两次', () => {
    expect(RL_STALE_AFTER_MS).toBe(30 * 60 * 1000);
  });

  it('失败栏目保留的旧条目标记为历史，成功栏目为当前', () => {
    const snapshot = loadExample();
    const failed = snapshot.channels[2];
    if (failed?.channel !== 'projects') throw new Error('样例栏目顺序变了');
    snapshot.channels[2] = {
      ...failed,
      status: 'network_error',
      coverage: 'partial',
      lastSuccessAt: '2026-12-26T12:00:00+08:00',
      items: [
        {
          id: 'old',
          title: '上次成功时的项目',
          url: null,
          state: 'open',
          rawState: null,
          deadline: null,
        },
      ],
    };

    const result = query(snapshot);

    expect(result.channels.map((c) => c.itemsHistorical)).toEqual([false, false, true, true]);
  });

  it('未登录与成功空列表在输出中可区分', () => {
    const snapshot = loadExample();
    const login = snapshot.channels[2];
    const empty = snapshot.channels[0];
    if (login?.channel !== 'projects' || empty?.channel !== 'projects') {
      throw new Error('样例栏目顺序变了');
    }
    snapshot.channels[2] = login;
    snapshot.channels[0] = { ...empty, items: [] };

    const result = query(snapshot);

    expect(result.channels[2]).toMatchObject({
      status: 'login_required',
      coverage: 'none',
      items: [],
      itemsHistorical: true,
    });
    expect(result.channels[0]).toMatchObject({
      status: 'ok',
      coverage: 'complete',
      items: [],
      itemsHistorical: false,
    });
  });

  it('事件按时间升序；同一时刻先项目后通知，栏目内按 eventId', () => {
    const snapshot = loadExample();
    const [project, notice] = snapshot.events;
    if (project?.channel !== 'projects' || notice?.channel !== 'notices') {
      throw new Error('样例事件结构变了');
    }
    const at = '2026-12-26T14:30:00+08:00';
    snapshot.events = [
      { ...notice, eventId: 'a', at }, // 通知：eventId 最小，但同刻应排在项目之后
      { ...project, eventId: 'c', at: '2026-12-26T15:00:00+08:00' },
      { ...project, eventId: 'd', at },
      { ...project, eventId: 'b', at },
    ];

    const result = query(snapshot, { view: 'changes' });

    expect(result.events.map((e) => e.eventId)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('不在站点域名内的条目链接被丢弃为 null（防御损坏或被篡改的快照）', () => {
    const snapshot = loadExample();
    const projects = snapshot.channels[0];
    if (projects?.channel !== 'projects') throw new Error('样例栏目顺序变了');
    snapshot.channels[0] = {
      ...projects,
      items: [
        {
          id: 'x',
          title: 't',
          url: 'https://eviltalents-ai.com/phish',
          state: 'open',
          rawState: null,
          deadline: null,
        },
        {
          id: 'y',
          title: 't',
          url: 'https://www.talents-ai.com/project/1',
          state: 'open',
          rawState: null,
          deadline: null,
        },
      ],
    };

    const result = query(snapshot, { view: 'projects' });

    expect(result.channels[0]?.items.map((item) => item.url)).toEqual([
      null,
      'https://www.talents-ai.com/project/1',
    ]);
  });

  it('站内链接里的查询参数、锚点与凭据不会输出', () => {
    const snapshot = loadExample();
    const projects = snapshot.channels[0];
    if (projects?.channel !== 'projects') throw new Error('样例栏目顺序变了');
    snapshot.channels[0] = {
      ...projects,
      items: [
        {
          id: 'x',
          title: 't',
          url: 'https://www.talents-ai.com/project/1?token=SECRET#top',
          state: 'open',
          rawState: null,
          deadline: null,
        },
        {
          id: 'y',
          title: 't',
          url: 'https://user:password@www.talents-ai.com/project/2',
          state: 'open',
          rawState: null,
          deadline: null,
        },
      ],
    };

    const result = query(snapshot, { view: 'projects' });

    expect(result.channels[0]?.items.map((item) => item.url)).toEqual([
      'https://www.talents-ai.com/project/1',
      null,
    ]);
  });

  it('查询结果通过输出契约校验', () => {
    const result = query(loadExample(), { site: 'siriser', view: 'changes' });

    expect(RlQueryResultSchema.safeParse(result).success).toBe(true);
  });
});
