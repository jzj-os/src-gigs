import { describe, expect, it } from 'vitest';

import { sendWebhookTest } from './webhook-test';

// 07-api.md §3.4：POST /settings/webhook-test —— 立即向 WEBHOOK_URL 发一条
// system.test 事件，返回响应状态码；未配置时明确报错。

const URL = 'http://127.0.0.1:9999/hook';
const SECRET = 'whsec_test';
const NOW = new Date('2026-11-29T12:00:00.000Z');

function makeFetch(status: number) {
  const calls: Array<{ headers: Record<string, string>; body: string }> = [];
  const impl = (async (_input: unknown, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    calls.push({ headers, body: typeof init?.body === 'string' ? init.body : '' });
    return new Response(null, { status });
  }) as typeof fetch;
  return { impl, calls };
}

describe('sendWebhookTest', () => {
  it('未配置 WEBHOOK_URL 时抛 WEBHOOK_NOT_CONFIGURED（400）', async () => {
    const { impl } = makeFetch(200);

    await expect(
      sendWebhookTest({ url: null, secret: SECRET, fetchImpl: impl, now: () => NOW }),
    ).rejects.toMatchObject({ code: 'WEBHOOK_NOT_CONFIGURED', httpStatus: 400 });
  });

  it('POST system.test 事件并返回响应状态码（2xx）', async () => {
    const { impl, calls } = makeFetch(200);

    const statusCode = await sendWebhookTest({
      url: URL,
      secret: SECRET,
      fetchImpl: impl,
      now: () => NOW,
    });

    expect(statusCode).toBe(200);
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.headers['content-type']).toBe('application/json');
    expect(call?.headers['x-orderscout-signature']).toMatch(/^v1=[0-9a-f]{64}$/);
    expect(call?.headers['x-orderscout-timestamp']).toBe(String(Math.floor(NOW.getTime() / 1000)));
    const payload = JSON.parse(call?.body ?? '{}');
    expect(payload.eventType).toBe('system.test');
    expect(payload.occurredAt).toBe(NOW.toISOString());
    expect(payload.data).toEqual({});
    expect(typeof payload.eventId).toBe('string');
    // 签名可验证
    const { verify } = await import('./signature');
    expect(
      verify(
        SECRET,
        {
          'x-orderscout-timestamp': call?.headers['x-orderscout-timestamp'],
          'x-orderscout-signature': call?.headers['x-orderscout-signature'],
        },
        call?.body ?? '',
        NOW,
      ),
    ).toBe(true);
  });

  it('返回非 2xx 响应状态码本身（由调用方展示）', async () => {
    const { impl } = makeFetch(503);

    const statusCode = await sendWebhookTest({
      url: URL,
      secret: SECRET,
      fetchImpl: impl,
      now: () => NOW,
    });

    expect(statusCode).toBe(503);
  });

  it('fetch 抛错时抛 WEBHOOK_DELIVERY_FAILED（502）', async () => {
    const impl = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;

    await expect(
      sendWebhookTest({ url: URL, secret: SECRET, fetchImpl: impl, now: () => NOW }),
    ).rejects.toMatchObject({ code: 'WEBHOOK_DELIVERY_FAILED', httpStatus: 502 });
  });
});
