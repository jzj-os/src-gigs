import { createManualOpportunity } from '@os/core';
import {
  clearQueue,
  clearTables,
  createDb,
  seedSettings,
  TEST_DATABASE_URL,
} from '@os/core/testing';
import { SourceConfigSchema } from '@os/shared';
import type { Db } from '@os/core';

// E2E 全局准备：清空测试库 → 种子（偏好 + 来源）→ 构造一条测试商机
export async function seedE2eData(db: Db): Promise<void> {
  await db.source.create({
    data: {
      code: 'manual',
      name: '手动录入',
      enabled: true,
      sessionStatus: 'logged_in',
      config: SourceConfigSchema.parse({}),
    },
  });
  await db.source.create({
    data: {
      code: 'programmer_inn',
      name: '程序员客栈',
      enabled: true,
      sessionStatus: 'unknown',
      config: SourceConfigSchema.parse({}),
    },
  });
  await seedSettings(db);

  const ctx = { db, boss: null, actor: 'user' as const, now: () => new Date() };
  await createManualOpportunity(
    ctx,
    {
      externalId: null,
      sourceUrl: null,
      title: 'E2E 种子：开发一个内部报表系统',
      description:
        '需要一个内部报表系统，包含数据导入、报表配置和导出功能。' +
        '预算 8000 元，工期 30 天，需要支持多角色权限。',
      detailText: null,
      budgetMinCents: 600000,
      budgetMaxCents: 1000000,
      budgetText: '6千-1万',
      durationDays: 30,
      publishedAt: null,
      deadlineAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      tags: ['报表'],
      sourceClosed: false,
    },
    { analyze: false },
  );
}

export default async function globalSetup(): Promise<void> {
  const db = createDb(TEST_DATABASE_URL);
  try {
    await clearQueue(db);
    await clearTables(db);
    await seedE2eData(db);
  } finally {
    await db.$disconnect();
  }
}
