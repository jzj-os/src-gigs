import type { FastifyInstance } from 'fastify';

import { AppError } from '@os/core';
import type { AppConfig } from '@os/core';

import {
  API_PREFIX,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  SESSION_COOKIE_NAME,
  isSessionValid,
  passwordMatches,
} from '../session';

const PUBLIC_PATHS = new Set([`${API_PREFIX}/health`, `${API_PREFIX}/auth/login`]);
const INTEGRATIONS_PREFIX = `${API_PREFIX}/integrations`;

// 07-api.md §2：路由分组与认证规则。
// 说明：集成接口用 Bearer token 认证，没有 cookie，因此不受 CSRF 头约束
// （CSRF 防护针对的是浏览器自动携带的 cookie）。
export function registerAuthHook(app: FastifyInstance, config: AppConfig): void {
  app.addHook('onRequest', async (req) => {
    const path = req.url.split('?')[0] ?? req.url;
    if (!path.startsWith(`${API_PREFIX}/`)) return; // 静态资源与 SPA

    // CSRF 对所有非 GET 的 API 请求生效（含登录）
    if (req.method !== 'GET' && req.headers[CSRF_HEADER] !== CSRF_HEADER_VALUE) {
      throw new AppError('FORBIDDEN', '缺少 CSRF 头', { httpStatus: 403 });
    }

    if (PUBLIC_PATHS.has(path)) return;

    if (path.startsWith(`${INTEGRATIONS_PREFIX}/`) || path === INTEGRATIONS_PREFIX) {
      if (!config.integrationToken) {
        throw new AppError('NOT_FOUND', 'Not found', { httpStatus: 404 });
      }
      const auth = req.headers.authorization ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : '';
      if (!passwordMatches(token, config.integrationToken)) {
        throw new AppError('UNAUTHORIZED', '集成 Token 无效', { httpStatus: 401 });
      }
      return;
    }

    const raw = req.cookies[SESSION_COOKIE_NAME];
    const unsigned = raw !== undefined ? req.unsignCookie(raw) : null;
    if (!unsigned || !unsigned.valid || !isSessionValid(unsigned.value, new Date())) {
      throw new AppError('UNAUTHORIZED', '未登录或会话已过期', { httpStatus: 401 });
    }
  });
}
