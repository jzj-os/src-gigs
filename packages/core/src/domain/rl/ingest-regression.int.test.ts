import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  clearTables,
  createDb,
  makeRlFailedBatch,
  makeRlProjectItem,
  makeRlProjectsBatch,
  TEST_DATABASE_URL,
  type Db,
} from '../../testing';
import { ingestRlBatch } from './ingest';

// 10-rl-monitor.md「回归测试」表中属于持久化与变化判定的四行；
// 每一行都应自动化，且测试期间不向真实用户投递任何提醒。
const T1 = '2026-12-26T14:00:00+08:00';
const T2 = '2026-12-26T14:15:00+08:00';
const T3 = '2026-12-26T14:30:00+08:00';
const T4 = '2026-12-26T14:45:00+08:00';

describe('RL 监测回归（持久化与变化判定）', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb(TEST_DATABASE_URL);
  });

  beforeEach(async () => {
    await clearTables(db);
    await db.rlAccount.create({ data: { site: 'talents_ai', account: 'main', enabled: true } });
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const project = (id: string, state: 'open' | 'full' = 'open') =>
    makeRlProjectItem({
      id,
      title: `项目 ${id}`,
      state,
      rawState: state === 'open' ? '可报名' : '已满',
    });

  async function ingest(
    checkedAt: string,
    ids: readonly string[],
    states: Record<string, 'open' | 'full'> = {},
  ) {
    const result = await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt,
        items: ids.map((id) => project(id, states[id] ?? 'open')),
      }),
    );
    expect(result.outcome).toBe('applied');
  }

  /** 待发送提醒：条目类写成「条目:类型」，账号类（登录、身份）只有类型 */
  async function reminders(): Promise<string[]> {
    const rows = await db.rlReminder.findMany({
      orderBy: { createdAt: 'asc' },
      include: { event: { select: { itemKey: true } } },
    });
    return rows.map((row) => (row.event === null ? row.kind : `${row.event.itemKey}:${row.kind}`));
  }

  async function events(): Promise<string[]> {
    const rows = await db.rlEvent.findMany({ orderBy: [{ at: 'asc' }, { seq: 'asc' }] });
    return rows.map((row) => `${row.itemKey}:${row.kind}`);
  }

  it('首轮 A、B，次轮 B、A，第三轮新增 C 且无通知：仅第三轮提醒 C 一次', async () => {
    await ingest(T1, ['A', 'B']);
    await ingest(T2, ['B', 'A']);
    expect(await reminders()).toEqual([]);

    await ingest(T3, ['B', 'A', 'C']);

    expect(await reminders()).toEqual(['C:discovered']);
    expect(await events()).toEqual(['C:discovered']);
  });

  it('A 满员 → 可接 → 满员 → 可接：两次可接提醒', async () => {
    await ingest(T1, ['A'], { A: 'full' });
    await ingest(T2, ['A']);
    await ingest(T3, ['A'], { A: 'full' });

    expect(await reminders()).toEqual(['A:now_open']);

    await ingest(T4, ['A']);

    expect(await reminders()).toEqual(['A:now_open', 'A:now_open']);
    expect(await events()).toEqual(['A:now_open', 'A:state_changed', 'A:now_open']);
  });

  it('A 出现 → 登录过期 → 恢复仍有 A：一次登录提醒，无误报消失或新增', async () => {
    await ingest(T1, ['A']);
    await ingestRlBatch(db, makeRlFailedBatch('projects', 'login_required', { checkedAt: T2 }));

    expect(await reminders()).toEqual(['login_required']);

    await ingest(T3, ['A']);

    expect(await reminders()).toEqual(['login_required']);
    expect(await events()).toEqual([]);
  });

  it('重复上报与乱序补报：每批只计一次，历史不倒退，提醒不重复', async () => {
    await ingest(T1, ['A']);
    const second = makeRlProjectsBatch({
      runId: 'run-2',
      checkedAt: T2,
      items: [project('A'), project('C')],
    });
    expect((await ingestRlBatch(db, second)).outcome).toBe('applied');

    const duplicate = await ingestRlBatch(db, second);
    const stale = await ingestRlBatch(
      db,
      makeRlProjectsBatch({ runId: 'run-1-again', checkedAt: T1, items: [project('A')] }),
    );

    expect(duplicate.outcome).toBe('duplicate');
    expect(stale.outcome).toBe('stale');
    expect(await reminders()).toEqual(['C:discovered']);
    expect(await events()).toEqual(['C:discovered']);
    expect(await db.rlCheck.count()).toBe(2);
  });
});
