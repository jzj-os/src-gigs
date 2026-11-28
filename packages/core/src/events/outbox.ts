// 03-domain.md §6：领域事件写 outbox，必须与触发它的业务变更在同一事务中调用。
import type { Prisma } from '../generated/client';
import type { Db } from '../db/client';

import { uuidv7 } from './uuid-v7';

/** 事务客户端（PrismaClient 与 $transaction 回调参数兼容 create） */
export type EventTx = Db | Prisma.TransactionClient;

export interface DomainEventData {
  readonly [key: string]: Prisma.InputJsonValue | null;
}

/**
 * 追加一条领域事件。payload 为事件信封（也是 Webhook 请求体）：
 * { eventId, eventType, occurredAt, data }。
 * data 只含摘要字段（03 §6 表格），不包含完整描述与凭证。
 */
export async function appendEvent(
  tx: EventTx,
  eventType: string,
  entityId: string,
  data: DomainEventData,
  occurredAt: Date = new Date(),
): Promise<{ id: string }> {
  const eventId = uuidv7(occurredAt);
  return tx.outboxEvent.create({
    data: {
      id: eventId,
      eventType,
      entityId,
      occurredAt,
      payload: {
        eventId,
        eventType,
        occurredAt: occurredAt.toISOString(),
        data,
      },
    },
    select: { id: true },
  });
}
