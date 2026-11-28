import fastify from 'fastify';

import type { SourceAdapter } from '../types';
import { createTestSiteAdapter } from './adapter';

// 06 §9：本地 Fastify 模拟平台，端口 0 随机分配。
// 内容为脱敏的虚构数据：不出现真实平台名、URL 或联系方式。
// 部分路由行为可通过返回的 state 对象在测试中切换（如会话状态）。
export interface TestSiteState {
  /** /session 是否显示已登录 */
  sessionOk: boolean;
}

export interface TestSite {
  readonly port: number;
  readonly url: string;
  readonly adapter: SourceAdapter;
  readonly state: TestSiteState;
  close(): Promise<void>;
}

export async function startTestSite(initial?: Partial<TestSiteState>): Promise<TestSite> {
  const state: TestSiteState = { sessionOk: true, ...initial };
  const app = fastify({ logger: false });

  app.get('/session', async () => {
    return state.sessionOk
      ? '<html><body><div data-session="ok">已登录</div></body></html>'
      : '<html><body><div data-session="none">未登录</div></body></html>';
  });

  app.get('/login', async () => {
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
    return reply.redirect('http://other.example.test/landing', 302);
  });

  app.get('/list', async () => {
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

  app.get('/empty-list', async () => {
    return '<html><body><ul data-test="list"></ul></body></html>';
  });

  app.get('/items/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!/^\d+$/.test(id)) return reply.code(404).send('not found');
    return `
<html><body>
  <h1 data-test="title">客户管理系统开发</h1>
  <div data-test="description">需要一套客户管理系统，包含客户录入与跟进记录。</div>
  <div data-test="budget">5000-10000</div>
  <div data-test="duration">30天</div>
  <div data-test="published">2026-11-20</div>
  <div data-test="content">功能需求：客户录入、跟进记录、报表导出。订单号 ${id}。</div>
</body></html>`;
  });

  app.get('/forbidden', async (_request, reply) => {
    return reply.code(403).send('<html><body>禁止访问</body></html>');
  });

  app.get('/server-error', async (_request, reply) => {
    return reply.code(500).send('<html><body>服务暂时不可用</body></html>');
  });

  app.get('/challenge', async () => {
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
