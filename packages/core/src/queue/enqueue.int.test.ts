import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { enqueue, createBoss, destroyBoss, type Boss } from '../queue';
import { clearQueue, clearTables, createDb, TEST_DATABASE_URL, type Db } from '../testing';

const UUID = '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a';

describe('enqueue（集成，pg-boss）', () => {
  let db: Db;
  let boss: Boss;

  beforeAll(async () => {
    db = createDb(TEST_DATABASE_URL);
    boss = await createBoss(TEST_DATABASE_URL);
  });

  beforeEach(async () => {
    await clearQueue(db);
  });

  afterAll(async () => {
    await destroyBoss(boss);
    await db.$disconnect();
  });

  it('合法 payload 入队成功，返回 job id', async () => {
    const id = await enqueue(boss, 'collection', { sourceCode: 'zbj', trigger: 'manual' });

    expect(id).not.toBeNull();
    const job = await boss.getJobById('collection', id ?? '');
    expect(job?.name).toBe('collection');
    expect(job?.data).toEqual({ sourceCode: 'zbj', trigger: 'manual' });
    expect(job?.singletonKey).toBe('collection:zbj');
  });

  it('payload 不合 schema 时抛 VALIDATION_ERROR 且信息含字段名', async () => {
    await expect(enqueue(boss, 'maintenance', { task: 'reindex' })).rejects.toSatisfy(
      (error: { code?: string; message?: string }) => {
        return error.code === 'VALIDATION_ERROR' && (error.message ?? '').includes('task');
      },
    );
  });

  it('同一 singletonKey 重复入队只保留一个（第二次返回 null）', async () => {
    const first = await enqueue(boss, 'analysis', { opportunityId: UUID });
    const second = await enqueue(boss, 'analysis', { opportunityId: UUID });

    expect(first).not.toBeNull();
    expect(second).toBeNull();
  });

  it('不同 singletonKey 的任务互不影响', async () => {
    const other = '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4b';
    const first = await enqueue(boss, 'analysis', { opportunityId: UUID });
    const second = await enqueue(boss, 'analysis', { opportunityId: other });

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    await clearTables(db);
  });
});
