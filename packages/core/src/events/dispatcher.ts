// 07-api.md §4：Webhook 投递。worker 内每 30 秒（间隔注入）执行一次，不走队列（03 §7）。
// WEBHOOK_URL 为空 → pending 事件全部置 skipped；
// 否则取 status IN (pending, failed) 且 (next_retry_at IS NULL OR <= now) 的事件，
// 按 occurred_at 排序最多 20 条：
//   事件类型不在 WEBHOOK_EVENTS → skipped
//   POST（超时 10 秒）带 X-OrderScout-Event-Id/Timestamp/Signature 三个头
//   2xx → sent；否则 attempts++，≥8 → dead，否则 failed + next_retry_at = now + min(2^attempts 分钟, 6 小时)
import type { Db } from '../db/client';
import { sign } from './signature';

export const WEBHOOK_BATCH_SIZE = 20;
export const WEBHOOK_MAX_ATTEMPTS = 8;
export const WEBHOOK_TIMEOUT_MS = 10_000;
export const WEBHOOK_RETRY_MAX_DELAY_MS = 6 * 60 * 60 * 1000;

const MINUTE_MS = 60 * 1000;

/** 失败后第 attempts 次重试的延迟：min(2^attempts 分钟, 6 小时) */
export function retryDelayMs(attempts: number): number {
  return Math.min(2 ** attempts * MINUTE_MS, WEBHOOK_RETRY_MAX_DELAY_MS);
}

export interface DispatchStats {
  readonly delivered: number;
  readonly failed: number;
  readonly skipped: number;
  readonly dead: number;
}

export interface DispatchRequest {
  readonly db: Db;
  /** config.webhook.url；null 表示未配置 */
  readonly webhookUrl: string | null;
  /** config.webhook.secret；URL 已配置时必填（config 校验保证） */
  readonly secret: string | null;
  /** config.webhook.events：订阅的事件类型 */
  readonly events: readonly string[];
  /** 注入 fetch（测试用假 fetch）；默认 globalThis.fetch */
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => Date;
}

const EMPTY_STATS: DispatchStats = { delivered: 0, failed: 0, skipped: 0, dead: 0 };

export async function dispatchWebhooks(deps: DispatchRequest): Promise<DispatchStats> {
  if (deps.webhookUrl === null) {
    const result = await deps.db.outboxEvent.updateMany({
      where: { status: 'pending' },
      data: { status: 'skipped' },
    });
    return { ...EMPTY_STATS, skipped: result.count };
  }
  const now = deps.now ?? (() => new Date());
  const due = await deps.db.outboxEvent.findMany({
    where: {
      status: { in: ['pending', 'failed'] },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now() } }],
    },
    orderBy: { occurredAt: 'asc' },
    take: WEBHOOK_BATCH_SIZE,
  });

  let delivered = 0;
  let failed = 0;
  let skipped = 0;
  let dead = 0;
  for (const event of due) {
    if (!deps.events.includes(event.eventType)) {
      await markSkipped(deps.db, event.id);
      skipped += 1;
      continue;
    }
    const ok = await deliver(deps, event.id, event.payload, now);
    if (ok) {
      delivered += 1;
    } else if (event.attempts + 1 >= WEBHOOK_MAX_ATTEMPTS) {
      dead += 1;
    } else {
      failed += 1;
    }
  }
  return { delivered, failed, skipped, dead };
}

async function markSkipped(db: Db, id: string): Promise<void> {
  await db.outboxEvent.update({ where: { id }, data: { status: 'skipped' } });
}

/** 投递单条事件；返回是否 2xx。失败时按重试规则更新状态。 */
async function deliver(
  deps: DispatchRequest,
  id: string,
  payload: unknown,
  now: () => Date,
): Promise<boolean> {
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(now().getTime() / 1000);
  const secret = deps.secret ?? '';
  const doFetch = deps.fetchImpl ?? globalThis.fetch;
  try {
    const response = await doFetch(deps.webhookUrl ?? '', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-orderscout-event-id': id,
        'x-orderscout-timestamp': String(timestamp),
        'x-orderscout-signature': sign(secret, timestamp, body),
      },
      body,
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    if (response.ok) {
      await deps.db.outboxEvent.update({
        where: { id },
        data: { status: 'sent', sentAt: now(), lastError: null },
      });
      return true;
    }
    await markFailed(deps.db, id, `HTTP ${response.status}`, now());
    return false;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await markFailed(deps.db, id, message, now());
    return false;
  }
}

/** 失败处理：attempts++；达到上限 → dead，否则 failed + next_retry_at */
async function markFailed(db: Db, id: string, message: string, now: Date): Promise<void> {
  const event = await db.outboxEvent.update({
    where: { id },
    data: { attempts: { increment: 1 }, lastError: message.slice(0, 500) },
    select: { attempts: true },
  });
  if (event.attempts >= WEBHOOK_MAX_ATTEMPTS) {
    await db.outboxEvent.update({
      where: { id },
      data: { status: 'dead', nextRetryAt: null },
    });
    return;
  }
  await db.outboxEvent.update({
    where: { id },
    data: {
      status: 'failed',
      nextRetryAt: new Date(now.getTime() + retryDelayMs(event.attempts)),
    },
  });
}
