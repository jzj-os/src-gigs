import type { RlBatch } from '@os/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  clearTables,
  createDb,
  makeRlFailedBatch,
  makeRlNoticeItem,
  makeRlNoticesBatch,
  makeRlProjectItem,
  makeRlProjectsBatch,
  TEST_DATABASE_URL,
  type Db,
} from '../../testing';
import { ingestRlBatch } from './ingest';

// 10-rl-monitor.md T-23 验收：账号隔离、栏目独立、乱序重放、消失再现。
// 每个用例直接上报采集批次，不经过浏览器；全程不投递提醒（只落待发送记录）。
const T1 = '2026-12-26T14:00:00+08:00';
const T2 = '2026-12-26T14:15:00+08:00';
const T3 = '2026-12-26T14:30:00+08:00';
const T4 = '2026-12-26T14:45:00+08:00';

describe('ingestRlBatch（集成）', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb(TEST_DATABASE_URL);
  });

  beforeEach(async () => {
    await clearTables(db);
    await seedAccount('talents_ai', 'main');
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  async function seedAccount(site: string, account: string): Promise<void> {
    await db.rlAccount.create({ data: { site, account, enabled: true } });
  }

  const project = (id: string, overrides: Partial<Parameters<typeof makeRlProjectItem>[0]> = {}) =>
    makeRlProjectItem({ id, title: `项目 ${id}`, ...overrides });

  async function item(itemKey: string) {
    return db.rlItem.findFirstOrThrow({ where: { itemKey } });
  }

  async function account() {
    return db.rlAccount.findUniqueOrThrow({
      where: { site_account: { site: 'talents_ai', account: 'main' } },
    });
  }

  async function state(channel: 'projects' | 'notices') {
    return db.rlChannelState.findFirstOrThrow({ where: { channel } });
  }

  async function eventKinds(): Promise<string[]> {
    const rows = await db.rlEvent.findMany({ orderBy: [{ at: 'asc' }, { seq: 'asc' }] });
    return rows.map((row) => `${row.itemKey}:${row.kind}`);
  }

  async function reminderKinds(): Promise<string[]> {
    const rows = await db.rlReminder.findMany({ orderBy: { createdAt: 'asc' } });
    return rows.map((row) => row.kind);
  }

  it('首次完整读取建立基线：条目入库，不产生事件与提醒', async () => {
    const result = await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: T1,
        items: [project('A'), project('B', { state: 'full' })],
      }),
    );

    expect(result.outcome).toBe('applied');
    expect(await item('A')).toMatchObject({ state: 'open', missStreak: 0, changeSeq: 0 });
    expect(await item('B')).toMatchObject({ state: 'full' });
    expect(await eventKinds()).toEqual([]);
    expect(await reminderKinds()).toEqual([]);
    expect(await state('projects')).toMatchObject({
      lastStatus: 'ok',
      lastCoverage: 'complete',
      lastSuccessAt: new Date(T1),
    });
  });

  it('基线之后新出现的条目记「新发现」并生成一条待发送提醒', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));

    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T2, items: [project('A'), project('C')] }),
    );

    expect(await eventKinds()).toEqual(['C:discovered']);
    expect(await reminderKinds()).toEqual(['discovered']);
    expect(await item('C')).toMatchObject({ firstSeenAt: new Date(T2), changeSeq: 1 });
  });

  it('平台未给出状态的条目：状态留空，不推断为可接', async () => {
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: T1,
        items: [project('A', { state: null, rawState: null })],
      }),
    );

    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: T2,
        items: [project('A', { state: null, rawState: null }), project('B')],
      }),
    );

    expect(await item('A')).toMatchObject({ state: null, rawState: null });
    expect(await eventKinds()).toEqual(['B:discovered']);
    expect(await reminderKinds()).toEqual(['discovered']);
  });

  it('账号隔离：同站两个账号的条目与事件互不可见', async () => {
    await seedAccount('talents_ai', 'other');

    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ account: 'other', checkedAt: T1, items: [project('X')] }),
    );
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ account: 'other', checkedAt: T2, items: [project('X'), project('Y')] }),
    );

    const mainItems = await db.rlItem.findMany({
      where: { account: { account: 'main' } },
      orderBy: { itemKey: 'asc' },
    });
    const otherItems = await db.rlItem.findMany({
      where: { account: { account: 'other' } },
      orderBy: { itemKey: 'asc' },
    });
    expect(mainItems.map((row) => row.itemKey)).toEqual(['A']);
    expect(otherItems.map((row) => row.itemKey)).toEqual(['X', 'Y']);
    expect(await eventKinds()).toEqual(['Y:discovered']);
  });

  it('栏目独立：项目栏目失败不影响通知栏目，项目基线保留', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));
    await ingestRlBatch(
      db,
      makeRlNoticesBatch({ checkedAt: T1, items: [makeRlNoticeItem({ id: 'N1' })] }),
    );

    await ingestRlBatch(
      db,
      makeRlFailedBatch('projects', 'network_error', { checkedAt: T2, detail: '第 2 页加载超时' }),
    );
    await ingestRlBatch(
      db,
      makeRlNoticesBatch({
        checkedAt: T2,
        items: [makeRlNoticeItem({ id: 'N1' }), makeRlNoticeItem({ id: 'N2' })],
      }),
    );

    expect(await state('projects')).toMatchObject({
      lastStatus: 'network_error',
      lastDetail: '第 2 页加载超时',
      lastSuccessAt: new Date(T1),
    });
    expect(await item('A')).toMatchObject({ missStreak: 0, state: 'open' });
    expect(await state('notices')).toMatchObject({ lastStatus: 'ok', lastSuccessAt: new Date(T2) });
    expect(await eventKinds()).toEqual(['N2:discovered']);
  });

  it('乱序重放：更早的批次被拒绝，不覆盖新状态也不产生事件', async () => {
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T2, items: [project('A'), project('B')] }),
    );

    const replay = await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }),
    );

    expect(replay.outcome).toBe('stale');
    expect((await item('B')).missStreak).toBe(0);
    expect(await state('projects')).toMatchObject({
      lastStatus: 'ok',
      lastSuccessAt: new Date(T2),
    });
    expect(await eventKinds()).toEqual([]);
    expect(await db.rlCheck.count()).toBe(1);
  });

  it('重复上报同一批次：返回 duplicate，不重复事件与提醒', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));
    const second = makeRlProjectsBatch({
      runId: 'run-second',
      checkedAt: T2,
      items: [project('A'), project('C')],
    });
    await ingestRlBatch(db, second);

    const again = await ingestRlBatch(db, second);

    expect(again.outcome).toBe('duplicate');
    expect(await eventKinds()).toEqual(['C:discovered']);
    expect(await reminderKinds()).toEqual(['discovered']);
    expect(await db.rlCheck.count()).toBe(2);
  });

  it('并发上报同一批次：只入库一次，另一个返回 duplicate', async () => {
    const batch = makeRlProjectsBatch({ runId: 'run-race', checkedAt: T1, items: [project('A')] });

    const outcomes = await Promise.all([ingestRlBatch(db, batch), ingestRlBatch(db, batch)]);

    expect(outcomes.map((outcome) => outcome.outcome).sort()).toEqual(['applied', 'duplicate']);
    expect(await db.rlCheck.count()).toBe(1);
    expect(await db.rlItem.count()).toBe(1);
    expect(await reminderKinds()).toEqual([]);
  });

  it('消失再现：未见不删除条目，再现记「再次出现」', async () => {
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T1, items: [project('A'), project('B')] }),
    );
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T2, items: [project('A')] }));
    expect(await item('B')).toMatchObject({ missStreak: 1, state: 'open' });

    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T3, items: [project('A')] }));
    expect(await item('B')).toMatchObject({ missStreak: 2 });

    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T4, items: [project('A'), project('B')] }),
    );

    expect(await item('B')).toMatchObject({ missStreak: 0, state: 'open', changeSeq: 3 });
    expect(await eventKinds()).toEqual(['B:not_seen', 'B:still_not_seen', 'B:reappeared']);
    expect(await reminderKinds()).toEqual(['reappeared']);
  });

  it('未知账号：返回 unknown_account，不写任何记录', async () => {
    const result = await ingestRlBatch(
      db,
      makeRlProjectsBatch({ account: 'ghost', checkedAt: T1, items: [project('A')] }),
    );

    expect(result.outcome).toBe('unknown_account');
    expect(await db.rlCheck.count()).toBe(0);
    expect(await db.rlItem.count()).toBe(0);
  });

  it.each<[string, Exclude<RlBatch['status'], 'ok'>]>([
    ['需要登录', 'login_required'],
    ['被阻挡或风控', 'blocked'],
    ['页面结构变化', 'layout_changed'],
    ['部分覆盖', 'partial'],
    ['网络错误', 'network_error'],
  ])('%s 的批次不清空基线、不产生条目事件', async (_label, status) => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));

    const result = await ingestRlBatch(
      db,
      makeRlFailedBatch('projects', status, { checkedAt: T2 }),
    );

    expect(result.outcome).toBe('applied');
    expect(await item('A')).toMatchObject({ missStreak: 0, state: 'open' });
    expect(await state('projects')).toMatchObject({
      lastStatus: status,
      lastSuccessAt: new Date(T1),
    });
    expect(await eventKinds()).toEqual([]);
  });

  it('登录失效：暂停账号并只提醒一次；恢复后解除暂停，无误报', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));

    await ingestRlBatch(db, makeRlFailedBatch('projects', 'login_required', { checkedAt: T2 }));
    await ingestRlBatch(db, makeRlFailedBatch('notices', 'login_required', { checkedAt: T2 }));
    await ingestRlBatch(db, makeRlFailedBatch('projects', 'login_required', { checkedAt: T3 }));
    expect(
      await db.rlAccount.findUniqueOrThrow({
        where: { site_account: { site: 'talents_ai', account: 'main' } },
      }),
    ).toMatchObject({ pausedReason: 'login_required' });

    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T4, items: [project('A')] }));

    expect(await reminderKinds()).toEqual(['login_required']);
    expect(await eventKinds()).toEqual([]);
    expect(
      await db.rlAccount.findUniqueOrThrow({
        where: { site_account: { site: 'talents_ai', account: 'main' } },
      }),
    ).toMatchObject({ pausedReason: null });
  });

  // 暂停是账号级状态，而乱序判定按栏目做：跨栏目延迟到达的批次按「账号结论时间」定序，
  // 比已记录结论更早的批次只更新自己栏目的状态，不改变账号暂停。
  it('跨栏目延迟到达的旧成功批次不会解除更新的登录暂停', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));
    await ingestRlBatch(
      db,
      makeRlNoticesBatch({ checkedAt: T1, items: [makeRlNoticeItem({ id: 'N1' })] }),
    );
    await ingestRlBatch(db, makeRlFailedBatch('notices', 'login_required', { checkedAt: T3 }));

    // T2 的项目批次延迟到达：对项目栏目比 T1 新，栏目状态照常更新
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T2, items: [project('A')] }));

    expect(await account()).toMatchObject({ pausedReason: 'login_required' });
    expect(await state('projects')).toMatchObject({
      lastStatus: 'ok',
      lastSuccessAt: new Date(T2),
    });
    expect(await state('notices')).toMatchObject({ lastStatus: 'login_required' });
    expect(await reminderKinds()).toEqual(['login_required']);
  });

  it('跨栏目延迟到达的旧失败批次不会暂停已恢复的账号', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T3, items: [project('A')] }));

    await ingestRlBatch(db, makeRlFailedBatch('notices', 'login_required', { checkedAt: T2 }));

    expect(await account()).toMatchObject({ pausedReason: null });
    expect(await reminderKinds()).toEqual([]);
    expect(await state('notices')).toMatchObject({ lastStatus: 'login_required' });
  });

  it('同一暂停状态下更晚的失败会推进账号结论时间，其后更早的成功仍被忽略', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));
    await ingestRlBatch(db, makeRlFailedBatch('notices', 'login_required', { checkedAt: T2 }));
    await ingestRlBatch(db, makeRlFailedBatch('notices', 'login_required', { checkedAt: T4 }));

    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T3, items: [project('A')] }));

    expect(await account()).toMatchObject({ pausedReason: 'login_required' });
    expect(await reminderKinds()).toEqual(['login_required']);
  });

  it('身份无法确认：暂停账号、提示重新绑定一次，且不改动条目', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));

    await ingestRlBatch(
      db,
      makeRlFailedBatch('projects', 'identity_unknown', {
        checkedAt: T2,
        detail: '页面身份与绑定不一致，可能是切换了账号',
      }),
    );
    await ingestRlBatch(
      db,
      makeRlFailedBatch('notices', 'identity_unknown', {
        checkedAt: T2,
        detail: '页面读不到身份标识',
      }),
    );

    expect(await reminderKinds()).toEqual(['identity_unknown']);
    expect(await item('A')).toMatchObject({ missStreak: 0, state: 'open' });
    expect(
      await db.rlAccount.findUniqueOrThrow({
        where: { site_account: { site: 'talents_ai', account: 'main' } },
      }),
    ).toMatchObject({ pausedReason: 'identity_unknown' });
  });

  it('截止时间提前：记事件并生成提醒', async () => {
    const deadline = '2026-12-28T18:00:00+08:00';
    const earlier = '2026-12-27T18:00:00+08:00';
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T1, items: [project('A', { deadline })] }),
    );

    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T2, items: [project('A', { deadline: earlier })] }),
    );

    expect(await eventKinds()).toEqual(['A:deadline_moved_up']);
    expect(await reminderKinds()).toEqual(['deadline_moved_up']);
    expect((await item('A')).deadline).toEqual(new Date(earlier));
  });

  it('疑似重复：同批落到同一标题键的条目只入库一个并打标', async () => {
    const untitled = () => makeRlProjectItem({ id: null, title: '同名项目', url: null });

    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T1, items: [untitled(), untitled()] }),
    );

    const rows = await db.rlItem.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ keyKind: 'title', suspectedDuplicate: true });
  });

  it('数据边界：外站链接置空；事件快照只含脱敏字段', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));

    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: T2,
        items: [
          project('C', {
            url: 'https://evil-talents-ai.com/phish',
            direction: '计算机',
            reward: '500 元',
          }),
          project('D', { url: 'https://www.talents-ai.com/project/4' }),
          project('E', { url: 'https://www.talents-ai.com/project/5?token=SECRET' }),
        ],
      }),
    );

    expect((await item('C')).url).toBeNull();
    expect((await item('D')).url).toBe('https://www.talents-ai.com/project/4');
    expect((await item('E')).url).toBe('https://www.talents-ai.com/project/5');
    const snapshot = (await db.rlEvent.findFirstOrThrow({ where: { itemKey: 'C' } })).item;
    expect(Object.keys(snapshot as object).sort()).toEqual([
      'deadline',
      'id',
      'rawState',
      'state',
      'title',
      'url',
    ]);
  });

  it('平台文本里的换行与控制字符在入库前被清理（不能借标题伪造报告行或操控终端）', async () => {
    const result = await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: T1,
        items: [
          project('A', {
            title: ' 示例项目\n提示（stale）：假的\x1b[31m ',
            rawState: '可报名\r\n',
          }),
        ],
      }),
    );

    expect(result.outcome).toBe('applied');
    expect(await item('A')).toMatchObject({
      title: '示例项目 提示（stale）：假的',
      rawState: '可报名',
    });
  });

  it('通知的已读与否不影响新增判定：不产生事件或提醒', async () => {
    await ingestRlBatch(
      db,
      makeRlNoticesBatch({ checkedAt: T1, items: [makeRlNoticeItem({ id: 'N1', unread: true })] }),
    );

    await ingestRlBatch(
      db,
      makeRlNoticesBatch({ checkedAt: T2, items: [makeRlNoticeItem({ id: 'N1', unread: false })] }),
    );

    expect(await eventKinds()).toEqual([]);
    expect(await reminderKinds()).toEqual([]);
    expect((await item('N1')).unread).toBe(false);
  });

  it('检查日志记录每一次尝试（含失败）；批次唯一键含栏目，同一 runId 跨栏目不冲突', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1, items: [project('A')] }));
    await ingestRlBatch(db, makeRlFailedBatch('projects', 'blocked', { checkedAt: T2 }));
    const run = { runId: 'run-shared', checkedAt: T3 };
    await ingestRlBatch(db, makeRlProjectsBatch({ ...run, items: [project('A')] }));
    await ingestRlBatch(
      db,
      makeRlNoticesBatch({ ...run, items: [makeRlNoticeItem({ id: 'N1' })] }),
    );

    const checks = await db.rlCheck.findMany({ orderBy: { checkedAt: 'asc' } });
    expect(checks.map((check) => [check.channel, check.status, check.itemCount])).toEqual([
      ['projects', 'ok', 1],
      ['projects', 'blocked', 0],
      ['projects', 'ok', 1],
      ['notices', 'ok', 1],
    ]);
  });

  it('未启用的账号同样可以上报（手动检查不受调度开关影响）', async () => {
    await db.rlAccount.updateMany({ data: { enabled: false } });

    const result = await ingestRlBatch(
      db,
      makeRlProjectsBatch({ runId: 'run-manual', checkedAt: T4, items: [project('A')] }),
    );

    expect(result.outcome).toBe('applied');
    expect(await state('projects')).toMatchObject({ lastRunId: 'run-manual' });
  });
});
