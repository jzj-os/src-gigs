import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';

import { PreferenceSchema, ScoringPolicySchema } from '@os/shared';

import { createDb, clearTables, TEST_DATABASE_URL, type Db } from '../testing';
import type { AppError } from '../errors';
import { readSettings } from './settings';

describe('readSettings（集成）', () => {
  let db: Db;

  beforeAll(async () => {
    db = createDb(TEST_DATABASE_URL);
  });

  beforeEach(async () => {
    await clearTables(db);
  });

  afterAll(async () => {
    await clearTables(db);
    await db.$disconnect();
  });

  it('读取 default 行并解析为 preference / policy', async () => {
    const preference = PreferenceSchema.parse({ minBudgetCents: 50000 });
    const policy = ScoringPolicySchema.parse({});
    await db.setting.create({ data: { id: 'default', preference, policy } });

    const settings = await readSettings(db);
    expect(settings.preference).toEqual(preference);
    expect(settings.policy).toEqual(policy);
  });

  it('default 行不存在时抛 SETTINGS_NOT_FOUND', async () => {
    await expect(readSettings(db)).rejects.toSatisfy((error: AppError) => {
      return error.code === 'SETTINGS_NOT_FOUND';
    });
  });
});
