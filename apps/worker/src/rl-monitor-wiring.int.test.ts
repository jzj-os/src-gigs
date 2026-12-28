import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createBoss, destroyBoss, enqueue, RL_MONITOR_QUEUE, type Boss, type RlMonitorPayload } from '@os/core';
import {
  clearQueue,
  clearSchedules,
  clearTables,
  createDb,
  TEST_DATABASE_URL,
  type Db,
} from '@os/core/testing';

import { registerHandlers, type WorkerHandlers } from './handlers';
import { RL_SCHEDULE_CRON, RL_SCHEDULE_KEY, startScheduleSync, syncRlSchedule } from './sync-schedules';

// 10-rl-monitor.md：RL 监测接入 pg-boss。队列里的任务交给 rlMonitor handler；
// 调度默认关闭——有账号开启调度才注册每 15 分钟的轮询，全部关闭后移除。
describe('RL 监测接入 pg-boss（集成）', () => {
  let db: Db;
  let boss: Boss;
  const noop: WorkerHandlers = {
    collection: async () => undefined,
    analysis: async () => undefined,
    maintenance: async () => undefined,
  };

  beforeAll(async () => {
    db = createDb(TEST_DATABASE_URL);
    boss = await createBoss(TEST_DATABASE_URL);
  });

  beforeEach(async () => {
    await clearQueue(db);
    await clearSchedules(db);
    await clearTables(db);
  });

  afterEach(async () => {
    await boss.offWork(RL_MONITOR_QUEUE);
  });

  afterAll(async () => {
    await destroyBoss(boss);
    await db.$disconnect();
  });

  it('入队的 rl-monitor 任务被 handler 收到，payload 原样送达', { timeout: 10_000 }, async () => {
    const received: RlMonitorPayload[] = [];
    await registerHandlers(boss, {
      ...noop,
      rlMonitor: async (payload) => {
        received.push(payload);
      },
    });

    await enqueue(boss, 'rlMonitor', { trigger: 'schedule' });

    await vi.waitFor(() => expect(received).toEqual([{ trigger: 'schedule' }]), {
      timeout: 8000,
      interval: 200,
    });
  });

  it('重复上报同一轮（单例键相同）只入队一次', async () => {
    const first = await enqueue(boss, 'rlMonitor', { trigger: 'schedule' });
    const second = await enqueue(boss, 'rlMonitor', { trigger: 'cli', site: 'siriser' });

    expect(first).not.toBeNull();
    expect(second).toBeNull();
  });

  it('默认关闭调度：没有账号开启调度时不注册轮询', async () => {
    await db.rlAccount.create({ data: { site: 'talents_ai', account: 'main', enabled: true } });

    expect(await syncRlSchedule(boss, db)).toEqual({ registered: 0, removed: 0 });
    expect(await boss.getSchedules(RL_MONITOR_QUEUE)).toHaveLength(0);
  });

  it('有账号开启调度：注册每 15 分钟的轮询，重复同步幂等', async () => {
    await db.rlAccount.create({
      data: { site: 'talents_ai', account: 'main', enabled: true, scheduleEnabled: true },
    });

    expect(await syncRlSchedule(boss, db)).toEqual({ registered: 1, removed: 0 });
    expect(await syncRlSchedule(boss, db)).toEqual({ registered: 0, removed: 0 });

    const schedules = await boss.getSchedules(RL_MONITOR_QUEUE);
    expect(schedules.map((schedule) => [schedule.key, schedule.cron])).toEqual([
      [RL_SCHEDULE_KEY, RL_SCHEDULE_CRON],
    ]);
  });

  it('全部账号关闭调度后移除轮询', async () => {
    const account = await db.rlAccount.create({
      data: { site: 'talents_ai', account: 'main', enabled: true, scheduleEnabled: true },
    });
    await syncRlSchedule(boss, db);
    await db.rlAccount.update({ where: { id: account.id }, data: { scheduleEnabled: false } });

    expect(await syncRlSchedule(boss, db)).toEqual({ registered: 0, removed: 1 });
    expect(await boss.getSchedules(RL_MONITOR_QUEUE)).toHaveLength(0);
  });

  it('worker 启动时的调度同步会一并处理 RL 轮询', async () => {
    await db.rlAccount.create({
      data: { site: 'siriser', account: 'main', enabled: true, scheduleEnabled: true },
    });

    const handle = startScheduleSync(boss, db, { intervalMs: 3_600_000 });
    await vi.waitFor(
      async () => {
        expect((await boss.getSchedules(RL_MONITOR_QUEUE)).map((s) => s.key)).toEqual([RL_SCHEDULE_KEY]);
      },
      { timeout: 8000, interval: 200 },
    );
    handle.stop();
  });
});
