import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';

import type { AppConfig, Db } from '@os/core';
import { apiError } from '@os/shared';

import { registerAuthHook } from './plugins/auth-hook';
import { registerErrorHandler } from './plugins/error-handler';
import { registerAuthRoutes } from './routes/auth';
import { registerHealthRoutes } from './routes/health';

export interface AppDeps {
  db: Db;
  config: AppConfig;
}

const API_PREFIX = '/api/v1';

// 01-architecture.md §3：buildApp(deps)，测试直接构造。
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cookie, { secret: deps.config.cookieSecret });
  await app.register(rateLimit, { global: false });

  registerErrorHandler(app);
  registerAuthHook(app, deps.config);
  registerHealthRoutes(app, deps.db);
  registerAuthRoutes(app, deps.config);
  registerStaticAndSpa(app);

  return app;
}

function webDistDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '../../web/dist');
}

function registerStaticAndSpa(app: FastifyInstance): void {
  const dist = webDistDir();
  const hasDist = existsSync(dist);

  app.setNotFoundHandler((req, reply) => {
    const isApi = req.url.split('?')[0]?.startsWith(`${API_PREFIX}/`) ?? false;
    if (!isApi && hasDist && req.method === 'GET') {
      return reply.sendFile('index.html');
    }
    return reply.status(404).send(apiError('NOT_FOUND', 'Not found'));
  });

  if (hasDist) {
    void app.register(fastifyStatic, { root: dist });
  }
}
