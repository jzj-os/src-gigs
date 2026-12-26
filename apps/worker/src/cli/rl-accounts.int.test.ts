import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AppError } from '@os/core';
import {
  clearTables,
  createDb,
  makeRlFailedBatch,
  makeRlProjectsBatch,
  TEST_DATABASE_URL,
  type Db,
} from '@os/core/testing';

import { addRlAccount, listRlAccounts } from './rl-accounts';

// 10-rl-monitor.md「平台清单与交付顺序」：默认只启用本人账号（别名 main），调度默认关闭。
describe('RL 账号管理（集成）', () => {
  let db: Db;

  beforeAll(() => {
    db = createDb(TEST_DATABASE_URL);
  });

  beforeEach(async () => {
    await clearTables(db);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('新增账号：默认启用、调度关闭', async () => {
    const added = await addRlAccount(db, { site: 'talents_ai', account: 'main' });

    expect(added).toEqual({ created: true, site: 'talents_ai', account: 'main' });
    expect(await db.rlAccount.findMany()).toMatchObject([
      {
        site: 'talents_ai',
        account: 'main',
        enabled: true,
        scheduleEnabled: false,
        pausedReason: null,
      },
    ]);
  });

  it('重复新增是幂等的，不覆盖已有设置', async () => {
    await addRlAccount(db, { site: 'siriser', account: 'main' });
    await db.rlAccount.updateMany({
      data: { scheduleEnabled: true, pausedReason: 'login_required' },
    });

    const again = await addRlAccount(db, { site: 'siriser', account: 'main' });

    expect(again.created).toBe(false);
    expect(await db.rlAccount.findMany()).toMatchObject([
      { scheduleEnabled: true, pausedReason: 'login_required' },
    ]);
  });

  it.each([
    ['未知平台代码', { site: 'linkedin', account: 'main' }],
    ['账号别名含路径字符', { site: 'talents_ai', account: '../x' }],
    ['账号别名含大写与点', { site: 'talents_ai', account: 'Main.1' }],
    ['账号别名为空', { site: 'talents_ai', account: '' }],
  ])('拒绝非法输入：%s', async (_label, input) => {
    await expect(addRlAccount(db, input)).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'VALIDATION_ERROR',
    );
    expect(await db.rlAccount.count()).toBe(0);
  });

  it('账号列表按交付顺序排列，带两个栏目的状态', async () => {
    await addRlAccount(db, { site: 'siriser', account: 'main' });
    await addRlAccount(db, { site: 'talents_ai', account: 'main' });
    const { ingestRlBatch } = await import('@os/core');
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ site: 'talents_ai', checkedAt: '2026-12-26T14:30:00+08:00' }),
    );
    await ingestRlBatch(
      db,
      makeRlFailedBatch('notices', 'login_required', {
        site: 'talents_ai',
        checkedAt: '2026-12-26T14:30:00+08:00',
      }),
    );

    const rows = await listRlAccounts(db);

    expect(rows.map((row) => row.site)).toEqual(['talents_ai', 'siriser']);
    expect(rows[0]).toMatchObject({
      account: 'main',
      enabled: true,
      scheduleEnabled: false,
      pausedReason: 'login_required',
      channels: [
        {
          channel: 'projects',
          status: 'ok',
          coverage: 'complete',
          lastSuccessAt: '2026-12-26T14:30:00+08:00',
        },
        { channel: 'notices', status: 'login_required', coverage: 'none', lastSuccessAt: null },
      ],
    });
    expect(rows[1]?.channels).toEqual([]);
  });
});
