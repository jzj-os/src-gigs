import type { RlBatch } from '@os/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  clearTables,
  createDb,
  makeRlProjectItem,
  makeRlProjectsBatch,
  TEST_DATABASE_URL,
  type Db,
} from '../../testing';
import { ingestRlBatch } from './ingest';
import {
  applyRlRetention,
  RL_CHECK_LOG_RETENTION_DAYS,
  RL_EVENT_RETENTION_DAYS,
} from './retention';

// 10-rl-monitor.md「数据边界」：运行日志保留 14 天，事件保留 90 天，
// 最近完整快照（条目与栏目状态）和去重索引保留至用户清除。
const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-26T15:00:00+08:00');
const T1400 = '2026-12-26T14:00:00+08:00';
const T1415 = '2026-12-26T14:15:00+08:00';
const T1430 = '2026-12-26T14:30:00+08:00';
const T1445 = '2026-12-26T14:45:00+08:00';

describe('applyRlRetention（集成）', () => {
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

  const project = (id: string) => makeRlProjectItem({ id, title: `项目 ${id}` });

  /** 三次完整读取：得到 3 条检查日志、2 个带提醒的事件（C、D 新发现）、3 个条目 */
  async function seedHistory(): Promise<void> {
    const batches: RlBatch[] = [
      makeRlProjectsBatch({ checkedAt: T1400, items: [project('A')] }),
      makeRlProjectsBatch({ checkedAt: T1415, items: [project('A'), project('C')] }),
      makeRlProjectsBatch({ checkedAt: T1430, items: [project('A'), project('C'), project('D')] }),
    ];
    for (const batch of batches) await ingestRlBatch(db, batch);
  }

  it('保留期常数与设计一致：日志 14 天，事件 90 天', () => {
    expect(RL_CHECK_LOG_RETENTION_DAYS).toBe(14);
    expect(RL_EVENT_RETENTION_DAYS).toBe(90);
  });

  it('删除超过保留期的检查日志与事件，事件对应的提醒随之删除', async () => {
    await seedHistory();
    const checks = await db.rlCheck.findMany({ orderBy: { checkedAt: 'asc' } });
    await db.rlCheck.update({
      where: { id: checks[0]?.id ?? '' },
      data: { createdAt: new Date(NOW.getTime() - 15 * DAY_MS) },
    });
    await db.rlCheck.update({
      where: { id: checks[1]?.id ?? '' },
      data: { createdAt: new Date(NOW.getTime() - 13 * DAY_MS) },
    });
    const events = await db.rlEvent.findMany({ orderBy: { seq: 'asc' } });
    await db.rlEvent.update({
      where: { id: events[0]?.id ?? '' },
      data: { at: new Date(NOW.getTime() - 91 * DAY_MS) },
    });
    await db.rlEvent.update({
      where: { id: events[1]?.id ?? '' },
      data: { at: new Date(NOW.getTime() - 89 * DAY_MS) },
    });

    const result = await applyRlRetention(db, { now: NOW });

    expect(result).toEqual({ checksDeleted: 1, eventsDeleted: 1 });
    expect(await db.rlCheck.count()).toBe(2);
    expect((await db.rlEvent.findMany()).map((event) => event.itemKey)).toEqual(['D']);
    expect((await db.rlReminder.findMany()).map((reminder) => reminder.kind)).toEqual([
      'discovered',
    ]);
  });

  it('条目与栏目状态不受保留期影响（保留至用户清除）', async () => {
    await seedHistory();
    await db.rlCheck.updateMany({ data: { createdAt: new Date(NOW.getTime() - 400 * DAY_MS) } });
    await db.rlEvent.updateMany({ data: { at: new Date(NOW.getTime() - 400 * DAY_MS) } });

    await applyRlRetention(db, { now: NOW });

    expect(await db.rlCheck.count()).toBe(0);
    expect(await db.rlEvent.count()).toBe(0);
    expect(
      (await db.rlItem.findMany({ orderBy: { itemKey: 'asc' } })).map((row) => row.itemKey),
    ).toEqual(['A', 'C', 'D']);
    expect(await db.rlChannelState.count()).toBe(1);
    // 去重索引仍在：之后再读到同样的条目，是更新而不是另建一行
    const again = await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T1445, items: [project('A'), project('C'), project('D')] }),
    );
    expect(again.outcome).toBe('applied');
    expect(await db.rlItem.count()).toBe(3);
    expect(await db.rlEvent.count()).toBe(0);
  });

  it('没有到期数据时不删除任何记录', async () => {
    await seedHistory();

    const result = await applyRlRetention(db, { now: NOW });

    expect(result).toEqual({ checksDeleted: 0, eventsDeleted: 0 });
    expect(await db.rlCheck.count()).toBe(3);
    expect(await db.rlEvent.count()).toBe(2);
  });
});
