import fastify from 'fastify';

import type { SourceAdapter } from '../types';
import { createTestSiteAdapter } from './adapter';

// 06 §9：本地 Fastify 模拟平台，端口 0 随机分配。
// 内容为脱敏的虚构数据：不出现真实平台名、URL 或联系方式。
// 部分路由行为可通过返回的 state 对象在测试中切换（如会话状态）。
export interface TestSiteState {
  /** /session 是否显示已登录 */
  sessionOk: boolean;
  /** 详情页按订单号返回 403（ACCESS_RESTRICTED 场景） */
  forbiddenIds: string[];
  /** 详情页按订单号返回 500（SOURCE_UNAVAILABLE 场景） */
  serverErrorIds: string[];
  /** /session 返回验证码页面（CHALLENGE_DETECTED 场景） */
  challengeOnSession: boolean;
  /** 列表页 302 的目标，null 表示正常返回列表 */
  listRedirectTo: string | null;
}

export interface TestSite {
  readonly port: number;
  readonly url: string;
  readonly adapter: SourceAdapter;
  readonly state: TestSiteState;
  close(): Promise<void>;
}

export async function startTestSite(initial?: Partial<TestSiteState>): Promise<TestSite> {
  const state: TestSiteState = {
    sessionOk: true,
    forbiddenIds: [],
    serverErrorIds: [],
    challengeOnSession: false,
    listRedirectTo: null,
    ...initial,
  };
  const app = fastify({ logger: false });

  app.get('/session', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    if (state.challengeOnSession) {
      return `
<html><body>
  <div class="captcha-box">请完成验证码</div>
  <p>为保障账号安全，需先通过安全验证。</p>
</body></html>`;
    }
    return state.sessionOk
      ? '<html><body><div data-session="ok">已登录</div></body></html>'
      : '<html><body><div data-session="none">未登录</div></body></html>';
  });

  app.get('/login', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <h1>登录</h1>
  <form>
    <label>账号 <input name="account" /></label>
    <label>密码 <input name="password" type="password" /></label>
  </form>
</body></html>`;
  });

  app.get('/redirect-to-login', async (_request, reply) => {
    return reply.redirect('/login', 302);
  });

  app.get('/away', async (_request, reply) => {
    // 跳到本机另一个 host 名（localhost），可达但不在 allowedHosts（127.0.0.1）
    return reply.redirect(`http://localhost:${port}/landing`, 302);
  });

  app.get('/landing', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return '<html><body><p>其他站点页面</p></body></html>';
  });

  app.get('/list', async (_request, reply) => {
    if (state.listRedirectTo !== null) {
      return reply.redirect(state.listRedirectTo, 302);
    }
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <ul data-test="list">
    <li data-test="item">
      <a data-test="item-link" href="/items/9001">进入详情</a>
      <span data-test="item-title">客户管理系统开发</span>
      <span data-test="item-budget">预算 5000-10000 元</span>
    </li>
    <li data-test="item">
      <a data-test="item-link" href="/items/9002">进入详情</a>
      <span data-test="item-title">办公自动化脚本</span>
    </li>
  </ul>
</body></html>`;
  });

  app.get('/empty-list', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return '<html><body><ul data-test="list"></ul></body></html>';
  });

  app.get('/items/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!/^\d+$/.test(id)) return reply.code(404).send('not found');
    if (state.forbiddenIds.includes(id)) return reply.code(403).send('forbidden');
    if (state.serverErrorIds.includes(id)) return reply.code(500).send('server error');
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <h1 data-test="title">客户管理系统开发</h1>
  <div data-test="description">需要一套客户管理系统，包含客户录入与跟进记录。</div>
  <div data-test="budget">5000-10000</div>
  <div data-test="duration">30天</div>
  <div data-test="published">2026-11-20</div>
  <div data-test="content">功能需求：客户录入、跟进记录、报表导出。订单号 ${id}。</div>
  <script>var contactPhone = '13812345678'; var contactEmail = 'ops@example.com';</script>
</body></html>`;
  });

  app.get('/forbidden', async (_request, reply) => {
    return reply.code(403).send('<html><body>禁止访问</body></html>');
  });

  app.get('/server-error', async (_request, reply) => {
    return reply.code(500).send('<html><body>服务暂时不可用</body></html>');
  });

  app.get('/challenge', async (_request, reply) => {
    reply.type('text/html; charset=utf-8');
    return `
<html><body>
  <div class="captcha-box">请完成验证码</div>
  <p>为保障账号安全，需先通过安全验证。</p>
</body></html>`;
  });

  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  const port = Number(new URL(address).port);
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    adapter: createTestSiteAdapter(`http://127.0.0.1:${port}`),
    state,
    close: () => app.close(),
  };
}
