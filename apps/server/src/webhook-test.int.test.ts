import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { AppConfig } from '@os/core';
import { createDb, TEST_DATABASE_URL, clearTables, type Db } from '@os/core/testing';

import { buildApp, type AppDeps } from './app';
import { CSRF_HEADERS, makeTestConfig, sessionCookie } from './int-helpers';

// 07-api.md §3.4：POST /settings/webhook-test。
// 已配置：向 WEBHOOK_URL 发送 system.test 事件，返回响应状态码；
// 未配置：400 WEBHOOK_NOT_CONFIGURED。

const WEBHOOK_URL = 'http://127.0.0.1:9999/hook';
const WEBHOOK_SECRET = 's'.repeat(32);

interface RecordedCall {
  readonly headers: Record<string, string>;
  readonly body: string;
}

function makeFetch(status: number, calls: RecordedCall[]): typeof fetch {
  return (async (_input: unknown, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    calls.push({ headers, body: typeof init?.body === 'string' ? init.body : '' });
    return new Response(null, { status });
  }) as typeof fetch;
}

describe('POST /settings/webhook-test（集成）', () => {
  let db: Db;

  beforeAll(async () => {
    db = createDb(TEST_DATABASE_URL);
  });

  beforeEach(async () => {
    await clearTables(db);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  function makeDeps(
    configOverrides: Record<string, string>,
    fetchImpl?: typeof fetch,
  ): { deps: AppDeps; config: AppConfig; calls: RecordedCall[] } {
    const config = makeTestConfig(configOverrides);
    const calls: RecordedCall[] = [];
    return { config, calls, deps: { db, config, fetch: fetchImpl ?? makeFetch(200, calls) } };
  }

  it('已配置时发送 system.test 事件并返回响应状态码', async () => {
    const { deps, calls } = makeDeps({
      WEBHOOK_URL,
      WEBHOOK_SECRET,
      INTEGRATION_TOKEN: 'i'.repeat(32),
    });
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/settings/webhook-test',
      cookies: sessionCookie(deps.config),
      headers: { ...CSRF_HEADERS },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ statusCode: 200 });
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(JSON.parse(call?.body ?? '{}').eventType).toBe('system.test');
    expect(call?.headers['x-orderscout-signature']).toMatch(/^v1=[0-9a-f]{64}$/);
    await app.close();
  });

  it('接收方返回非 2xx 时原样返回状态码', async () => {
    const calls: RecordedCall[] = [];
    const { deps, config } = makeDeps(
      { WEBHOOK_URL, WEBHOOK_SECRET, INTEGRATION_TOKEN: 'i'.repeat(32) },
      makeFetch(500, calls),
    );
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/settings/webhook-test',
      cookies: sessionCookie(config),
      headers: { ...CSRF_HEADERS },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ statusCode: 500 });
    await app.close();
  });

  it('未配置 WEBHOOK_URL 时返回 400 WEBHOOK_NOT_CONFIGURED', async () => {
    const { deps, config, calls } = makeDeps({ INTEGRATION_TOKEN: 'i'.repeat(32) });
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/settings/webhook-test',
      cookies: sessionCookie(config),
      headers: { ...CSRF_HEADERS },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('WEBHOOK_NOT_CONFIGURED');
    expect(calls).toHaveLength(0);
    await app.close();
  });

  it('fetch 失败时返回 502 WEBHOOK_DELIVERY_FAILED', async () => {
    const config = makeTestConfig({
      WEBHOOK_URL,
      WEBHOOK_SECRET,
      INTEGRATION_TOKEN: 'i'.repeat(32),
    });
    const failing = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;
    const app = await buildApp({ db, config, fetch: failing });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/settings/webhook-test',
      cookies: sessionCookie(config),
      headers: { ...CSRF_HEADERS },
    });

    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('WEBHOOK_DELIVERY_FAILED');
    await app.close();
  });
});
