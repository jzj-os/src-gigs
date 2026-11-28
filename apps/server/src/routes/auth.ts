import type { FastifyInstance } from 'fastify';

import { AppError } from '@os/core';
import type { AppConfig } from '@os/core';
import { LoginRequestSchema, apiSuccess } from '@os/shared';

import {
  API_PREFIX,
  SESSION_COOKIE_NAME,
  SESSION_TTL_DAYS,
  createSessionValue,
  passwordMatches,
} from '../session';

// E2E 全套共 6 次登录（含错误密码用例），单管理员本地应用放宽到 10 次/分钟
const LOGIN_RATE_LIMIT = { max: 10, timeWindow: '1 minute' } as const;
const SESSION_MAX_AGE_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;

export function registerAuthRoutes(app: FastifyInstance, config: AppConfig): void {
  app.post(
    `${API_PREFIX}/auth/login`,
    {
      schema: { body: LoginRequestSchema },
      config: { rateLimit: LOGIN_RATE_LIMIT },
    },
    async (req, reply) => {
      const { password } = LoginRequestSchema.parse(req.body);
      if (!passwordMatches(password, config.adminPassword)) {
        throw new AppError('UNAUTHORIZED', '密码不正确', { httpStatus: 401 });
      }
      reply.setCookie(SESSION_COOKIE_NAME, createSessionValue(new Date()), {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
        signed: true,
        maxAge: SESSION_MAX_AGE_SECONDS,
      });
      return apiSuccess({ ok: true });
    },
  );

  app.post(`${API_PREFIX}/auth/logout`, async (_req, reply) => {
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return apiSuccess({ ok: true });
  });

  app.get(`${API_PREFIX}/auth/me`, async () => apiSuccess({ authenticated: true }));
}
