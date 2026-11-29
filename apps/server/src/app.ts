import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';

import type { AppConfig, Db, DomainCtx } from '@os/core';
import { apiError } from '@os/shared';

import { registerAuthHook } from './plugins/auth-hook';
import { registerErrorHandler } from './plugins/error-handler';
import { registerAuthRoutes } from './routes/auth';
import { registerAnalyticsRoutes } from './routes/analytics';
import { registerDashboardRoutes } from './routes/dashboard';
import { registerOpportunityActionRoutes } from './routes/opportunity-actions';
import { registerOpportunityRoutes } from './routes/opportunities';
import { registerSettingsRoutes } from './routes/settings';
import { registerSourceRoutes } from './routes/sources';
import { registerTaskRoutes } from './routes/tasks';
import { registerHealthRoutes } from './routes/health';
import { registerIntegrationRoutes } from './routes/integrations';

export interface AppDeps {
  db: Db;
  config: AppConfig;
  /** pg-boss 实例：server 只做 send；为 null 时 /settings/rescore 返回 503 */
  boss?: DomainCtx['boss'];
  /** 注入 fetch（webhook-test 端点用，测试替换）；默认 globalThis.fetch */
  fetch?: typeof fetch;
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
  registerOpportunityRoutes(app, domainCtx(deps));
  registerOpportunityActionRoutes(app, domainCtx(deps));
  registerSettingsRoutes(app, domainCtx(deps), deps.config.webhook, deps.fetch ?? globalThis.fetch);
  registerSourceRoutes(app, domainCtx(deps));
  registerTaskRoutes(app, domainCtx(deps));
  registerIntegrationRoutes(app, domainCtx(deps));
  registerDashboardRoutes(app, domainCtx(deps), deps.config);
  registerAnalyticsRoutes(app, domainCtx(deps));
  registerStaticAndSpa(app);

  return app;
}

// 03 §8：领域服务 ctx；server 端 actor 固定为 'user'
function domainCtx(deps: AppDeps): DomainCtx {
  return { db: deps.db, boss: deps.boss ?? null, actor: 'user', now: () => new Date() };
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
