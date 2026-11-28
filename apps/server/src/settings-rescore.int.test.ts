import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';
import { createBoss, destroyBoss, type Boss } from '@os/core';
import { clearQueue, createDb, seedSettings, TEST_DATABASE_URL, type Db } from '@os/core/testing';

import { buildApp } from './app';
import { CSRF_HEADERS, makeTestConfig, sessionCookie } from './int-helpers';

// 07-api.md §3.4：POST /settings/rescore 入队 maintenance rescore_all
describe('POST /settings/rescore（集成）', () => {
  let db: Db;
  let app: FastifyInstance;
  let cookies: Record<string, string>;
  let boss: Boss;

  beforeAll(async () => {
    db = await createDb(TEST_DATABASE_URL);
    boss = await createBoss(TEST_DATABASE_URL);
    const config = makeTestConfig();
    app = await buildApp({ db, config, boss });
    cookies = sessionCookie(config);
    await clearQueue(db);
    await db.setting.deleteMany();
    await seedSettings(db);
  });

  afterAll(async () => {
    await app.close();
    await destroyBoss(boss);
    await db.$disconnect();
  });

  it('入队 maintenance rescore_all 并返回 202', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/settings/rescore',
      cookies,
      headers: CSRF_HEADERS,
    });
    expect(res.statusCode).toBe(202);
    expect(res.json().success).toBe(true);
    const rows = await db.$queryRaw<Array<{ name: string; data: unknown }>>`
      SELECT name, data FROM pgboss.job WHERE name = 'maintenance'
    `;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.data).toMatchObject({ task: 'rescore_all' });
  });
});
