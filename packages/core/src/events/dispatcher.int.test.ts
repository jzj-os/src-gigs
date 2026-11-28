import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { createDb, clearTables, TEST_DATABASE_URL, type Db } from '../testing';
import { uuidv7 } from './uuid-v7';

import { dispatchWebhooks, WEBHOOK_TIMEOUT_MS, type DispatchStats } from './dispatcher';

// 07-api.md §4：Webhook 投递。WEBHOOK_URL 为空 → pending 全 skipped；
// 取 pending/failed 且到期的事件，按 occurred_at 排序最多 20 条；
// 未订阅类型 → skipped；2xx → sent；否则 attempts++，≥8 → dead，
// 否则 failed + next_retry_at = now + min(2^attempts 分钟, 6 小时)。

const NOW = new Date('2026-11-29T12:00:00.000Z');
const URL = 'http://127.0.0.1:9999/hook';
const SECRET = 'whsec_test_secret';
const EVENTS = ['opportunity.qualified', 'opportunity.expiring', 'collector.failed'];

interface RecordedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string;
}

function makeFetch(
  behavior: (req: RecordedRequest, index: number) => { status: number } | { throw: Error },
) {
  const requests: RecordedRequest[] = [];
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    const raw = new Headers(init?.headers);
    raw.forEach((value, key) => {
      headers[key] = value;
    });
    const req: RecordedRequest = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? init.body : '',
    };
    const index = requests.length;
    requests.push(req);
    const result = behavior(req, index);
    if ('throw' in result) throw result.throw;
    return new Response(null, { status: result.status });
  };
  return { impl, requests };
}

describe('dispatchWebhooks（集成）', () => {
  let db: Db;

  beforeEach(async () => {
    db = createDb(TEST_DATABASE_URL);
    await clearTables(db);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  async function seedEvent(
    overrides: Partial<{
      eventType: string;
      entityId: string;
      status: 'pending' | 'failed' | 'sent' | 'skipped' | 'dead';
      attempts: number;
      nextRetryAt: Date | null;
      occurredAt: Date;
    }> = {},
  ): Promise<{ id: string; eventId: string }> {
    const occurredAt = overrides.occurredAt ?? NOW;
    const eventId = uuidv7(occurredAt);
    const row = await db.outboxEvent.create({
      data: {
        id: eventId,
        eventType: overrides.eventType ?? 'opportunity.qualified',
        entityId: overrides.entityId ?? '00000000-0000-4000-8000-000000000001',
        payload: {
          eventId,
          eventType: overrides.eventType ?? 'opportunity.qualified',
          occurredAt: occurredAt.toISOString(),
          data: { opportunityId: '00000000-0000-4000-8000-000000000001' },
        },
        status: overrides.status ?? 'pending',
        attempts: overrides.attempts ?? 0,
        nextRetryAt: overrides.nextRetryAt ?? null,
        occurredAt,
      },
    });
    return { id: row.id, eventId: row.id };
  }

  function deps(
    overrides: Partial<{
      webhookUrl: string | null;
      secret: string | null;
      events: readonly string[];
      fetchImpl: typeof fetch;
    }> = {},
  ) {
    return {
      db,
      webhookUrl: overrides.webhookUrl === undefined ? URL : overrides.webhookUrl,
      secret: overrides.secret === undefined ? SECRET : overrides.secret,
      events: overrides.events ?? EVENTS,
      fetchImpl: overrides.fetchImpl,
      now: () => NOW,
    };
  }

  it('WEBHOOK_URL 为空时 pending 事件全部置 skipped，不发起请求', async () => {
    await seedEvent();
    await seedEvent();
    const sent = await seedEvent({ status: 'sent' });
    const { impl } = makeFetch(() => ({ status: 200 }));

    const stats = await dispatchWebhooks({ ...deps({ webhookUrl: null }), fetchImpl: impl });

    expect(stats).toEqual<DispatchStats>({ delivered: 0, failed: 0, skipped: 2, dead: 0 });
    const rows = await db.outboxEvent.findMany();
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(sent.id)?.status).toBe('sent');
    expect(rows.filter((r) => r.status === 'skipped')).toHaveLength(2);
  });

  it('投递成功：2xx → sent 并记录 sentAt，请求带签名三头且可验签', async () => {
    const seeded = await seedEvent();
    const { impl, requests } = makeFetch(() => ({ status: 200 }));

    const stats = await dispatchWebhooks({ ...deps(), fetchImpl: impl });

    expect(stats.delivered).toBe(1);
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: seeded.id } });
    expect(row.status).toBe('sent');
    expect(row.sentAt).toEqual(NOW);
    expect(row.attempts).toBe(0);

    expect(requests).toHaveLength(1);
    const req = requests[0];
    expect(req?.url).toBe(URL);
    expect(req?.method).toBe('POST');
    expect(req?.headers['content-type']).toBe('application/json');
    expect(req?.headers['x-orderscout-event-id']).toBe(seeded.eventId);
    expect(req?.headers['x-orderscout-timestamp']).toBe(String(Math.floor(NOW.getTime() / 1000)));
    expect(req?.headers['x-orderscout-signature']).toMatch(/^v1=[0-9a-f]{64}$/);
    const { verify } = await import('./signature');
    expect(
      verify(
        SECRET,
        {
          'x-orderscout-timestamp': req?.headers['x-orderscout-timestamp'],
          'x-orderscout-signature': req?.headers['x-orderscout-signature'],
        },
        req?.body ?? '',
        NOW,
      ),
    ).toBe(true);
    expect(JSON.parse(req?.body ?? '{}')).toMatchObject({
      eventId: seeded.eventId,
      eventType: 'opportunity.qualified',
    });
  });

  it('事件类型不在 WEBHOOK_EVENTS 中 → skipped，不发起请求', async () => {
    await seedEvent({ eventType: 'opportunity.created' });
    const { impl, requests } = makeFetch(() => ({ status: 200 }));

    const stats = await dispatchWebhooks({ ...deps(), fetchImpl: impl });

    expect(stats.skipped).toBe(1);
    expect(stats.delivered).toBe(0);
    expect(requests).toHaveLength(0);
  });

  it('非 2xx → failed，attempts=1，next_retry_at = now + 2 分钟', async () => {
    const seeded = await seedEvent();
    const { impl } = makeFetch(() => ({ status: 500 }));

    const stats = await dispatchWebhooks({ ...deps(), fetchImpl: impl });

    expect(stats.failed).toBe(1);
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: seeded.id } });
    expect(row.status).toBe('failed');
    expect(row.attempts).toBe(1);
    expect(row.nextRetryAt).toEqual(new Date(NOW.getTime() + 2 * 60 * 1000));
    expect(row.lastError).toContain('500');
  });

  it('fetch 抛错（网络错误/超时）→ failed，同非 2xx 处理', async () => {
    const seeded = await seedEvent();
    const { impl } = makeFetch(() => ({ throw: new Error('connection refused') }));

    const stats = await dispatchWebhooks({ ...deps(), fetchImpl: impl });

    expect(stats.failed).toBe(1);
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: seeded.id } });
    expect(row.status).toBe('failed');
    expect(row.attempts).toBe(1);
    expect(row.lastError).toContain('connection refused');
  });

  it('attempts 达到 8 → dead，不再排定重试', async () => {
    const seeded = await seedEvent({ status: 'failed', attempts: 7 });
    const { impl } = makeFetch(() => ({ status: 503 }));

    const stats = await dispatchWebhooks({ ...deps(), fetchImpl: impl });

    expect(stats.dead).toBe(1);
    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: seeded.id } });
    expect(row.status).toBe('dead');
    expect(row.attempts).toBe(8);
    expect(row.nextRetryAt).toBeNull();
  });

  it('只投递到期事件：next_retry_at 未到的 failed 不投递', async () => {
    const dueFailed = await seedEvent({
      status: 'failed',
      attempts: 1,
      nextRetryAt: new Date(NOW.getTime() - 1000),
    });
    const notDue = await seedEvent({
      status: 'failed',
      attempts: 1,
      nextRetryAt: new Date(NOW.getTime() + 60 * 1000),
    });
    const { impl, requests } = makeFetch(() => ({ status: 200 }));

    await dispatchWebhooks({ ...deps(), fetchImpl: impl });

    expect(requests).toHaveLength(1);
    const due = await db.outboxEvent.findUniqueOrThrow({ where: { id: dueFailed.id } });
    const later = await db.outboxEvent.findUniqueOrThrow({ where: { id: notDue.id } });
    expect(due.status).toBe('sent');
    expect(later.status).toBe('failed');
  });

  it('按 occurred_at 排序，单次最多 20 条', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      const seeded = await seedEvent({ occurredAt: new Date(NOW.getTime() + i * 1000) });
      ids.push(seeded.eventId);
    }
    const { impl, requests } = makeFetch(() => ({ status: 200 }));

    const stats = await dispatchWebhooks({ ...deps(), fetchImpl: impl });

    expect(stats.delivered).toBe(20);
    expect(requests).toHaveLength(20);
    const remaining = await db.outboxEvent.count({ where: { status: 'pending' } });
    expect(remaining).toBe(5);
    // 最早的发生时间先投递
    expect(requests[0]?.body).toContain(ids[0]);
    expect(requests[19]?.body).toContain(ids[19]);
    expect(JSON.parse(requests[19]?.body ?? '{}').eventId).not.toBe(ids[24]);
  });

  it('WEBHOOK_TIMEOUT_MS 为 10 秒', () => {
    expect(WEBHOOK_TIMEOUT_MS).toBe(10_000);
  });
});
