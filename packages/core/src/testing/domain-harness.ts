import { PreferenceSchema, ScoringPolicySchema, SourceConfigSchema } from '@os/shared';

import { createBoss, destroyBoss, type Boss } from '../queue';
import { createDb, type Db } from '../db/client';
import { clearQueue, clearTables, TEST_DATABASE_URL } from './db';
import type { DomainCtx } from '../domain/services/ctx';

// 领域服务集成测试脚手架：真实测试数据库 + pg-boss + 固定时钟。
export interface DomainHarness {
  readonly db: Db;
  readonly boss: Boss;
  readonly ctx: DomainCtx;
  seedSource: (code: string) => Promise<string>;
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

export async function createDomainHarness(): Promise<DomainHarness> {
  const db = createDb(TEST_DATABASE_URL);
  const boss = await createBoss(TEST_DATABASE_URL);
  const ctx: DomainCtx = {
    db,
    boss,
    actor: 'user',
    now: () => new Date(),
  };
  return {
    db,
    boss,
    ctx,
    seedSource: (code: string) => seedSource(db, code),
    reset: async () => {
      await clearQueue(db);
      await clearTables(db);
      await seedSettings(db);
    },
    close: async () => {
      await destroyBoss(boss);
      await db.$disconnect();
    },
  };
}

export async function seedSettings(db: Db): Promise<void> {
  await db.setting.create({
    data: {
      id: 'default',
      preference: PreferenceSchema.parse({}),
      policy: ScoringPolicySchema.parse({}),
    },
  });
}

export async function seedSource(db: Db, code: string): Promise<string> {
  const source = await db.source.create({
    data: {
      code,
      name: `来源 ${code}`,
      enabled: true,
      config: SourceConfigSchema.parse({}),
    },
  });
  return source.id;
}
