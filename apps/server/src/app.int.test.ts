import { sign } from '@fastify/cookie';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadConfig } from '@os/core';
import { createDb, TEST_DATABASE_URL, type Db } from '@os/core/testing';

import { buildApp, type AppDeps } from './app';
import { CSRF_HEADER, CSRF_HEADER_VALUE, SESSION_COOKIE_NAME, createSessionValue } from './session';

// 07-api.md §2/§3.6、§6：认证、CSRF、错误处理
function testEnv(): Record<string, string> {
  return {
    DATABASE_URL: TEST_DATABASE_URL,
    ADMIN_PASSWORD: 'a-very-long-password',
    COOKIE_SECRET: 'c'.repeat(32),
  };
}

describe('server 骨架（集成）', () => {
  let deps: AppDeps;
  let db: Db;

  beforeAll(async () => {
    const config = loadConfig(testEnv());
    db = createDb(TEST_DATABASE_URL);
    deps = { db, config };
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('GET /health 返回 ok 和数据库状态', async () => {
    const app = await buildApp(deps);

    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data).toEqual({ status: 'ok', db: 'ok' });
    await app.close();
  });

  it('正确密码登录返回 200 并设置签名 HttpOnly Strict cookie', async () => {
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { [CSRF_HEADER]: CSRF_HEADER_VALUE },
      payload: { password: 'a-very-long-password' },
    });

    expect(res.statusCode).toBe(200);
    const setCookie = res.headers['set-cookie'] as unknown as string[];
    const cookie = Array.isArray(setCookie) ? (setCookie[0] ?? '') : String(setCookie ?? '');
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    await app.close();
  });

  it('错误密码返回 401', async () => {
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { [CSRF_HEADER]: CSRF_HEADER_VALUE },
      payload: { password: 'totally-wrong' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
    await app.close();
  });

  it('登录缺少 CSRF 头返回 403', async () => {
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { password: 'a-very-long-password' },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('FORBIDDEN');
    await app.close();
  });

  it('登录请求体不合 schema 返回 400 VALIDATION_ERROR', async () => {
    const app = await buildApp(deps);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { [CSRF_HEADER]: CSRF_HEADER_VALUE },
      payload: {},
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
    await app.close();
  });

  it('未登录访问受保护接口返回 401', async () => {
    const app = await buildApp(deps);

    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });

    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
    await app.close();
  });

  it('有效 session 访问 /auth/me 返回 200', async () => {
    const app = await buildApp(deps);
    const cookieValue = sign(createSessionValue(new Date()), deps.config.cookieSecret);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: cookieValue },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().data.authenticated).toBe(true);
    await app.close();
  });

  it('被篡改的 session cookie 返回 401', async () => {
    const app = await buildApp(deps);
    const cookieValue = `${sign(createSessionValue(new Date()), deps.config.cookieSecret)}x`;

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: cookieValue },
    });

    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('过期的 session 返回 401', async () => {
    const app = await buildApp(deps);
    const expired = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
    const cookieValue = sign(createSessionValue(expired), deps.config.cookieSecret);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: cookieValue },
    });

    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('非 GET 请求缺少 CSRF 头返回 403', async () => {
    const app = await buildApp(deps);
    const cookieValue = sign(createSessionValue(new Date()), deps.config.cookieSecret);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      cookies: { [SESSION_COOKIE_NAME]: cookieValue },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('FORBIDDEN');
    await app.close();
  });

  it('未知异常返回 500 INTERNAL_ERROR 且不包含堆栈', async () => {
    const app = await buildApp(deps);
    const cookieValue = sign(createSessionValue(new Date()), deps.config.cookieSecret);
    app.get('/api/v1/boom', async () => {
      throw new Error('boom: secret stack details');
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/boom',
      cookies: { [SESSION_COOKIE_NAME]: cookieValue },
    });

    expect(res.statusCode).toBe(500);
    const body = res.json();
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain('secret stack');
    await app.close();
  });

  it('未配置 INTEGRATION_TOKEN 时集成接口返回 404', async () => {
    const config = loadConfig({ ...testEnv(), INTEGRATION_TOKEN: '' });
    const app = await buildApp({ db, config });

    const res = await app.inject({ method: 'GET', url: '/api/v1/integrations/opportunities/top' });

    expect(res.statusCode).toBe(404);
    await app.close();
  });

  it('集成接口 Bearer token 错误返回 401', async () => {
    const config = loadConfig({ ...testEnv(), INTEGRATION_TOKEN: 't'.repeat(32) });
    const app = await buildApp({ db, config });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/opportunities/top',
      headers: { authorization: 'Bearer wrong-token' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
    await app.close();
  });
});

describe('登录限流（集成）', () => {
  it('一分钟内第 6 次登录返回 429 RATE_LIMITED', async () => {
    const config = loadConfig(testEnv());
    const rateLimitDb = createDb(TEST_DATABASE_URL);
    const app = await buildApp({ db: rateLimitDb, config });

    for (let i = 0; i < 5; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { [CSRF_HEADER]: CSRF_HEADER_VALUE },
        payload: { password: 'totally-wrong' },
      });
      expect(res.statusCode).toBe(401);
    }

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { [CSRF_HEADER]: CSRF_HEADER_VALUE },
      payload: { password: 'a-very-long-password' },
    });

    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe('RATE_LIMITED');
    await app.close();
    await rateLimitDb.$disconnect();
  });
});
