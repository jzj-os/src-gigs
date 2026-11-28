import type { FastifyInstance } from 'fastify';

import type { Db } from '@os/core';
import { apiSuccess } from '@os/shared';

import { API_PREFIX } from '../session';

export function registerHealthRoutes(app: FastifyInstance, db: Db): void {
  app.get(`${API_PREFIX}/health`, async () => {
    let dbStatus: 'ok' | 'error' = 'ok';
    try {
      await db.$queryRaw`SELECT 1`;
    } catch {
      dbStatus = 'error';
    }
    return apiSuccess({ status: 'ok', db: dbStatus });
  });
}
