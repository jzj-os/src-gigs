import { z } from 'zod';
import { PgBoss } from 'pg-boss';

import { AppError } from '../errors';
import {
  COLLECTION_QUEUE,
  ANALYSIS_QUEUE,
  MAINTENANCE_QUEUE,
  QUEUE_DEFINITIONS,
  parsePayload,
  type QueueName,
} from './definitions';

export type Boss = InstanceType<typeof PgBoss>;

// pg-boss schema 与业务数据同库（01 §1）
export const PG_BOSS_SCHEMA = 'pgboss';

export async function createBoss(connectionString: string): Promise<Boss> {
  const boss = new PgBoss({ connectionString, schema: PG_BOSS_SCHEMA });
  const started = await boss.start();
  // pg-boss 12 需要显式创建队列（重试/超时是队列属性）；幂等
  for (const def of [
    QUEUE_DEFINITIONS.collection,
    QUEUE_DEFINITIONS.analysis,
    QUEUE_DEFINITIONS.maintenance,
  ]) {
    await started.createQueue(def.name, { ...def.queueOptions });
  }
  return started;
}

export async function destroyBoss(boss: Boss): Promise<void> {
  await boss.stop({ close: true, graceful: true, timeout: 30 });
}

export function singletonOptionsFor<T extends QueueName>(
  queue: T,
  payload: z.infer<(typeof QUEUE_DEFINITIONS)[T]['schema']>,
): { singletonKey: string; singletonSeconds: number } {
  const def = QUEUE_DEFINITIONS[queue];
  return {
    singletonKey: def.singletonKey(payload as never),
    singletonSeconds: def.singletonSeconds,
  };
}

/**
 * 入队。payload 先过 Zod 校验（03 §7），单例键相同的待处理任务只保留一个。
 * 返回 job id；被单例去重时返回 null。
 */
export async function enqueue(
  boss: Boss,
  queue: QueueName,
  payload: unknown,
): Promise<string | null> {
  let parsed: unknown;
  try {
    parsed = parsePayload(queue, payload);
  } catch (error) {
    const issues =
      error instanceof z.ZodError
        ? error.issues.map((issue) => issue.path.join('.') || '(root)').join(', ')
        : '未知校验错误';
    throw new AppError('VALIDATION_ERROR', `任务 payload 不合法：${queue}（${issues}）`);
  }
  const { singletonKey, singletonSeconds } = singletonOptionsFor(queue, parsed as never);
  return boss.send(QUEUE_DEFINITIONS[queue].name, parsed as object, {
    singletonKey,
    singletonSeconds,
  });
}
