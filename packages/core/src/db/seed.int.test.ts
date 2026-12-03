import { PreferenceSchema, ScoringPolicySchema, SourceConfigSchema } from '@os/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { seedDatabase } from '../../prisma/seed';
import { createDb, type Db } from './client';
import { clearTables, TEST_DATABASE_URL } from '../testing/db';

describe('种子数据（集成）', () => {
  let db: Db;

  beforeEach(async () => {
    db = createDb(TEST_DATABASE_URL);
    await clearTables(db);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('首次执行写入四个来源和 default 设置', async () => {
    await seedDatabase(db);

    const sources = await db.source.findMany({ orderBy: { code: 'asc' } });
    expect(sources.map((s) => s.code)).toEqual([
      'boss_zhipin',
      'manual',
      'programmer_inn',
      'zbj_jianzhi',
    ]);
    expect(sources.map((s) => s.enabled)).toEqual([false, true, false, false]);
    for (const source of sources) {
      expect(() => SourceConfigSchema.parse(source.config)).not.toThrow();
    }
    // CDP 搭车模式：boss_zhipin 必须带调试端点
    const boss = sources.find((s) => s.code === 'boss_zhipin');
    expect(boss?.config).toMatchObject({ cdpEndpoint: 'http://127.0.0.1:9222' });

    const setting = await db.setting.findUnique({ where: { id: 'default' } });
    expect(setting).not.toBeNull();
    expect(PreferenceSchema.parse(setting?.preference).targetHourlyCents).toBe(20000);
    expect(ScoringPolicySchema.parse(setting?.policy).unknownDimensionScore).toBe(40);
  });

  it('重复执行结果不变（幂等）', async () => {
    await seedDatabase(db);
    const first = {
      sources: await db.source.findMany({ orderBy: { code: 'asc' } }),
      setting: await db.setting.findUnique({ where: { id: 'default' } }),
    };

    await seedDatabase(db);
    const second = {
      sources: await db.source.findMany({ orderBy: { code: 'asc' } }),
      setting: await db.setting.findUnique({ where: { id: 'default' } }),
    };

    expect(second.sources).toHaveLength(first.sources.length);
    expect(second.sources.map((s) => [s.code, s.name, s.enabled, s.config])).toEqual(
      first.sources.map((s) => [s.code, s.name, s.enabled, s.config]),
    );
    expect(second.setting?.preference).toEqual(first.setting?.preference);
    expect(second.setting?.policy).toEqual(first.setting?.policy);
    expect(second.setting?.id).toBe('default');
  });
});
