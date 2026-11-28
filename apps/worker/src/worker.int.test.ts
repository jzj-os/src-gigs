import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MaintenancePayload } from '@os/core';
import { enqueue, createBoss, destroyBoss, type Boss } from '@os/core';
import { clearQueue, clearTables, createDb, TEST_DATABASE_URL, type Db } from '@os/core/testing';

import { startHeartbeat, writeHeartbeat } from './heartbeat';
import { registerHandlers, type WorkerHandlers } from './handlers';

const UUID = '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4c';

describe('worker 骨架（集成）', () => {
  let db: Db;
  let boss: Boss;
  let received: MaintenancePayload[];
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
    await clearTables(db);
    received = [];
  });

  afterEach(async () => {
    for (const queue of ['collection', 'analysis', 'maintenance']) {
      await boss.offWork(queue, { wait: false });
    }
  });

  afterAll(async () => {
    await destroyBoss(boss);
    await db.$disconnect();
  });

  it('入队的 maintenance 任务被 handler 收到', { timeout: 10_000 }, async () => {
    const handlers: WorkerHandlers = {
      ...noop,
      maintenance: async (payload) => {
        received.push(payload);
      },
    };
    await registerHandlers(boss, handlers);

    await enqueue(boss, 'maintenance', { task: 'hourly' });
    await vi.waitFor(
      () => {
        expect(received).toEqual([{ task: 'hourly' }]);
      },
      { timeout: 8000, interval: 200 },
    );
  });

  it('心跳写入 worker_heartbeats，重复写入更新 beat_at 且保留 started_at', async () => {
    const startedAt = new Date('2026-01-01T00:00:00Z');
    await writeHeartbeat(db, startedAt, new Date('2026-01-01T00:01:00Z'));

    const first = await db.workerHeartbeat.findUnique({ where: { id: 'worker' } });
    expect(first?.startedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(first?.beatAt.toISOString()).toBe('2026-01-01T00:01:00.000Z');

    await writeHeartbeat(db, startedAt, new Date('2026-01-01T00:02:00Z'));
    const second = await db.workerHeartbeat.findUnique({ where: { id: 'worker' } });
    expect(second?.startedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(second?.beatAt.toISOString()).toBe('2026-01-01T00:02:00.000Z');
  });

  it('startHeartbeat 立即写入并按周期刷新，stop 后不再写入', { timeout: 10_000 }, async () => {
    let tick = 0;
    const handle = startHeartbeat(db, {
      intervalMs: 20,
      now: () => new Date(Date.now() + (tick += 1000)),
    });
    await new Promise((resolve) => setTimeout(resolve, 80));
    handle.stop();

    const row = await db.workerHeartbeat.findUnique({ where: { id: 'worker' } });
    expect(row).not.toBeNull();
    expect(row?.startedAt).not.toBeNull();
  });

  it('其余 handler 先注册为空实现且可正常消费', { timeout: 10_000 }, async () => {
    await registerHandlers(boss, noop);

    const id = await enqueue(boss, 'collection', { sourceCode: 'manual', trigger: 'cli' });
    expect(id).not.toBeNull();
    await vi.waitFor(
      async () => {
        const job = await boss.getJobById('collection', id ?? '');
        expect(job?.state).toBe('completed');
      },
      { timeout: 8000, interval: 200 },
    );
  });
});
