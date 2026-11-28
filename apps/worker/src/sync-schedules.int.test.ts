import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { COLLECTION_QUEUE } from '@os/core';
import { SourceConfigSchema } from '@os/shared';
import { createDomainHarness, clearSchedules, type DomainHarness } from '@os/core/testing';

import { startScheduleSync, syncSourceSchedules, SCHEDULE_KEY_PREFIX } from './sync-schedules';

// 03-domain.md §7：来源 cron 同步。
// enabled && scheduleEnabled && !pausedReason && listUrls 非空 的来源，
// 用 config.scheduleCron 在 collection 队列上注册 schedule；条件不满足的移除。

const TZ = 'Asia/Shanghai';
const CRON_A = '0 9,13,18 * * *';
const CRON_B = '30 8 * * 1-5';

// pg-boss 12 的 schedule 名必须等于队列名（外键约束），来源维度用 options.key 区分
function keyOf(sourceCode: string): string {
  return `${SCHEDULE_KEY_PREFIX}${sourceCode}`;
}

function schedulableConfig(cron: string = CRON_A) {
  return SourceConfigSchema.parse({
    listUrls: ['https://example.com/list'],
    scheduleCron: cron,
  });
}

describe('syncSourceSchedules（集成）', () => {
  let harness: DomainHarness;

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    await clearSchedules(harness.db);
  });

  afterAll(async () => {
    await harness.close();
  });

  async function seedSource(
    code: string,
    overrides: Partial<{
      enabled: boolean;
      scheduleEnabled: boolean;
      pausedReason: string;
      config: object;
    }> = {},
  ): Promise<void> {
    await harness.db.source.create({
      data: {
        code,
        name: `来源 ${code}`,
        enabled: overrides.enabled ?? true,
        scheduleEnabled: overrides.scheduleEnabled ?? true,
        pausedReason: overrides.pausedReason ?? null,
        config: overrides.config ?? schedulableConfig(),
      },
    });
  }

  async function schedules(): Promise<
    Array<{
      key: string;
      cron: string;
      data: unknown;
      tz: string | null;
      singletonKey: string | null;
    }>
  > {
    const rows = await harness.boss.getSchedules(COLLECTION_QUEUE);
    return rows.map((s) => ({
      key: s.key,
      cron: s.cron,
      data: s.data,
      tz: s.timezone,
      singletonKey: (s.options as { singletonKey?: string } | null)?.singletonKey ?? null,
    }));
  }

  it('满足条件的来源注册 collection schedule', async () => {
    await seedSource('prog_inn');

    await syncSourceSchedules(harness.boss, harness.db, TZ);

    const rows = await schedules();
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row?.key).toBe(keyOf('prog_inn'));
    expect(row?.cron).toBe(CRON_A);
    expect(row?.tz).toBe(TZ);
    expect(row?.data).toEqual({ sourceCode: 'prog_inn', trigger: 'schedule' });
    expect(row?.singletonKey).toBe('collection:prog_inn');
  });

  it('来源禁用后已注册的 schedule 被移除', async () => {
    await seedSource('prog_inn');
    await syncSourceSchedules(harness.boss, harness.db, TZ);
    expect(await schedules()).toHaveLength(1);

    await harness.db.source.update({
      where: { code: 'prog_inn' },
      data: { enabled: false },
    });
    await syncSourceSchedules(harness.boss, harness.db, TZ);

    expect(await schedules()).toHaveLength(0);
  });

  it.each([
    ['暂停', { pausedReason: 'SESSION_EXPIRED' }],
    ['scheduleEnabled 关闭', { scheduleEnabled: false }],
    ['listUrls 为空', { config: SourceConfigSchema.parse({}) }],
  ] as const)('%p 的来源 schedule 被移除', async (_label, overrides) => {
    await seedSource('prog_inn');
    await syncSourceSchedules(harness.boss, harness.db, TZ);
    expect(await schedules()).toHaveLength(1);

    await harness.db.source.update({
      where: { code: 'prog_inn' },
      data: { ...overrides },
    });
    await syncSourceSchedules(harness.boss, harness.db, TZ);

    expect(await schedules()).toHaveLength(0);
  });

  it('cron 变化后 schedule 更新', async () => {
    await seedSource('prog_inn');
    await syncSourceSchedules(harness.boss, harness.db, TZ);

    await harness.db.source.update({
      where: { code: 'prog_inn' },
      data: { config: schedulableConfig(CRON_B) },
    });
    await syncSourceSchedules(harness.boss, harness.db, TZ);

    const rows = await schedules();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.cron).toBe(CRON_B);
    expect(rows[0]?.key).toBe(keyOf('prog_inn'));
  });

  it('不触碰其他队列（maintenance）的 schedule', async () => {
    await seedSource('prog_inn');
    await harness.boss.schedule('maintenance', '0 * * * *', { task: 'hourly' }, { tz: TZ });

    await syncSourceSchedules(harness.boss, harness.db, TZ);

    const maintenance = await harness.boss.getSchedules('maintenance');
    expect(maintenance).toHaveLength(1);
    expect(await schedules()).toHaveLength(1);
  });

  it('cron 相同时不重复改动（幂等）', async () => {
    await seedSource('prog_inn');
    await syncSourceSchedules(harness.boss, harness.db, TZ);
    const first = await schedules();

    await syncSourceSchedules(harness.boss, harness.db, TZ);

    expect(await schedules()).toEqual(first);
    expect(await harness.boss.getSchedules(COLLECTION_QUEUE)).toHaveLength(1);
  });
});

describe('startScheduleSync（集成）', () => {
  let harness: DomainHarness;

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    await clearSchedules(harness.db);
  });

  afterAll(async () => {
    await harness.close();
  });

  it('启动立即同步一次，按间隔重复执行，stop 后停止', { timeout: 10_000 }, async () => {
    await harness.db.source.create({
      data: {
        code: 'prog_inn',
        name: '来源 prog_inn',
        enabled: true,
        scheduleEnabled: true,
        config: schedulableConfig(),
      },
    });

    const handle = startScheduleSync(harness.boss, harness.db, {
      intervalMs: 100,
      tz: TZ,
    });
    try {
      // 启动立即同步一次
      await vi.waitFor(
        async () => {
          expect(await harness.boss.getSchedules(COLLECTION_QUEUE)).toHaveLength(1);
        },
        { timeout: 2000, interval: 50 },
      );
      // 禁用来源后，下一个同步周期移除 schedule
      await harness.db.source.update({
        where: { code: 'prog_inn' },
        data: { enabled: false },
      });
      await vi.waitFor(
        async () => {
          expect(await harness.boss.getSchedules(COLLECTION_QUEUE)).toHaveLength(0);
        },
        { timeout: 2000, interval: 50 },
      );
    } finally {
      handle.stop();
    }
    // stop 后不再同步：重新启用来源，schedule 不应再被注册
    await harness.db.source.update({
      where: { code: 'prog_inn' },
      data: { enabled: true },
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(await harness.boss.getSchedules(COLLECTION_QUEUE)).toHaveLength(0);
  });
});
