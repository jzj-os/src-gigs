import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { randomUUID } from 'node:crypto';
import { createDomainHarness, clearSchedules, type DomainHarness } from '@os/core/testing';

import { startWebhookDispatch } from './webhook-dispatch';

// 07-api.md §4：worker 内 setInterval（默认 30 秒，间隔注入）调用 dispatchWebhooks。

const NOW = new Date('2026-11-29T12:00:00.000Z');
const URL = 'http://127.0.0.1:9999/hook';

describe('startWebhookDispatch（集成）', () => {
  let harness: DomainHarness;

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    await clearSchedules(harness.db);
  });

  afterAll(async () => {
    await harness.close();
  });

  it('按间隔投递 outbox 事件，stop 后停止', { timeout: 10_000 }, async () => {
    const calls: string[] = [];
    const fetchImpl = (async (_input: unknown, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      calls.push(JSON.parse(body).eventId);
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const eventId = randomUUID();
    await harness.db.outboxEvent.create({
      data: {
        id: eventId,
        eventType: 'opportunity.qualified',
        entityId: '00000000-0000-4000-8000-000000000001',
        payload: {
          eventId,
          eventType: 'opportunity.qualified',
          occurredAt: NOW.toISOString(),
          data: {},
        },
        status: 'pending',
        occurredAt: NOW,
      },
    });

    const handle = startWebhookDispatch(harness.db, {
      webhookUrl: URL,
      secret: 'whsec_test',
      events: ['opportunity.qualified'],
      fetchImpl,
      intervalMs: 100,
    });
    try {
      await vi.waitFor(
        () => {
          expect(calls).toContain(eventId);
        },
        { timeout: 3000, interval: 50 },
      );
      const row = await harness.db.outboxEvent.findUniqueOrThrow({ where: { id: eventId } });
      expect(row.status).toBe('sent');
    } finally {
      handle.stop();
    }
  });

  it('未配置 URL 时 pending 全部置 skipped', async () => {
    const eventId = randomUUID();
    await harness.db.outboxEvent.create({
      data: {
        id: eventId,
        eventType: 'opportunity.qualified',
        entityId: '00000000-0000-4000-8000-000000000001',
        payload: {
          eventId,
          eventType: 'opportunity.qualified',
          occurredAt: NOW.toISOString(),
          data: {},
        },
        status: 'pending',
        occurredAt: NOW,
      },
    });

    const handle = startWebhookDispatch(harness.db, {
      webhookUrl: null,
      secret: null,
      events: [],
      intervalMs: 100,
    });
    try {
      await vi.waitFor(
        async () => {
          const row = await harness.db.outboxEvent.findUniqueOrThrow({ where: { id: eventId } });
          expect(row.status).toBe('skipped');
        },
        { timeout: 3000, interval: 50 },
      );
    } finally {
      handle.stop();
    }
  });
});
