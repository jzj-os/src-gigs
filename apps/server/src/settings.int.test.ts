import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import { PreferenceSchema, ScoringPolicySchema } from '@os/shared';
import {
  clearQueue,
  createDb,
  seedSettings,
  TEST_DATABASE_URL,
  type Db,
} from '@os/core/testing';

import { buildApp } from './app';
import { CSRF_HEADERS, makeTestConfig, sessionCookie } from './int-helpers';

// 07-api.md §3.4：GET/PUT /settings、POST /settings/rescore
describe('设置路由（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;
  let appWithoutBoss: FastifyInstance;

  const inject = (app: FastifyInstance, method: string, url: string, payload?: object) =>
    app.inject({
      method,
      url,
      cookies,
      headers: CSRF_HEADERS,
      ...(payload === undefined ? {} : { payload }),
    });

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config, boss: null }); // boss=null：rescore 返回 503
    appWithoutBoss = app;
    cookies = sessionCookie(config);

    await clearQueue(db);
    await db.setting.deleteMany();
    await seedSettings(db);
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
  });

  it('GET /settings 返回 preference 与 policy', async () => {
    const res = await inject(app, 'GET', '/api/v1/settings');
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.preference.targetHourlyCents).toBe(20000);
    expect(data.policy.unknownDimensionScore).toBe(40);
  });

  it('PUT /settings 整体替换并持久化', async () => {
    const preference = PreferenceSchema.parse({ targetHourlyCents: 25000, minBudgetCents: 200000 });
    const policy = ScoringPolicySchema.parse({ unknownDimensionScore: 50 });
    const res = await inject(app, 'PUT', '/api/v1/settings', { preference, policy });

    expect(res.statusCode).toBe(200);
    expect(res.json().data.preference.targetHourlyCents).toBe(25000);
    const stored = await db.setting.findUniqueOrThrow({ where: { id: 'default' } });
    expect((stored.preference as { targetHourlyCents: number }).targetHourlyCents).toBe(25000);
    expect((stored.policy as { unknownDimensionScore: number }).unknownDimensionScore).toBe(50);
  });

  it('PUT /settings preference 非法返回 400 VALIDATION_ERROR', async () => {
    const policy = ScoringPolicySchema.parse({});
    const res = await inject(app, 'PUT', '/api/v1/settings', {
      preference: { targetHourlyCents: -5 },
      policy,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('PUT /settings policy 非法返回 400 VALIDATION_ERROR', async () => {
    const preference = PreferenceSchema.parse({});
    const res = await inject(app, 'PUT', '/api/v1/settings', {
      preference,
      policy: { unknownDimensionScore: '高' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('PUT /settings 缺少一部分返回 400', async () => {
    const res = await inject(app, 'PUT', '/api/v1/settings', {
      preference: PreferenceSchema.parse({}),
    });
    expect(res.statusCode).toBe(400);
  });

  it('boss 未注入时 POST /settings/rescore 返回 503', async () => {
    const res = await inject(appWithoutBoss, 'POST', '/api/v1/settings/rescore');
    expect(res.statusCode).toBe(503);
    expect(res.json().success).toBe(false);
  });
});
