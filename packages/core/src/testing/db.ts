import type { Db } from '../db/client';

// 集成测试数据库连接串。本地默认指向 docker-compose 创建的 order_scout_test，
// CI 中通过 TEST_DATABASE_URL 覆盖。
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://order_scout:change_me@127.0.0.1:5432/order_scout_test';

// 外键依赖顺序：先删子表再删父表。
// 清空 pg-boss 的任务表（03 §7：pgboss schema 与业务同库）
export async function clearQueue(db: Db): Promise<void> {
  await db.$executeRawUnsafe('TRUNCATE pgboss.job');
}

// 清空 pg-boss 的定时表（T-19 来源 cron 同步测试用）
export async function clearSchedules(db: Db): Promise<void> {
  await db.$executeRawUnsafe('TRUNCATE pgboss.schedule');
}

export async function clearTables(db: Db): Promise<void> {
  // RL 监测表（10-rl-monitor.md）：先删子表再删账号
  await db.rlReminder.deleteMany();
  await db.rlEvent.deleteMany();
  await db.rlCheck.deleteMany();
  await db.rlChannelState.deleteMany();
  await db.rlItem.deleteMany();
  await db.rlAccount.deleteMany();
  await db.executionRecord.deleteMany();
  await db.score.deleteMany();
  await db.decision.deleteMany();
  await db.analysis.deleteMany();
  await db.outboxEvent.deleteMany();
  await db.collectionTask.deleteMany();
  await db.opportunity.deleteMany();
  await db.source.deleteMany();
  await db.setting.deleteMany();
  await db.workerHeartbeat.deleteMany();
}
