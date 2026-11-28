import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startTestSite, type TestSite } from './server';

// 06 §9：本地 Fastify 模拟平台。内容脱敏：不出现真实平台名与 URL。
describe('模拟站点（集成）', () => {
  let site: TestSite;

  beforeAll(async () => {
    site = await startTestSite();
  });

  afterAll(async () => {
    await site.close();
    // 端口 0 随机分配（06 §9）
    expect(site.port).toBeGreaterThan(0);
  });

  it('正常列表页包含两条订单链接', async () => {
    const res = await fetch(`${site.url}/list`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('/items/9001');
    expect(html).toContain('/items/9002');
  });

  it('详情页返回标题与正文', async () => {
    const res = await fetch(`${site.url}/items/9001`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-test="title"');
    expect(html).toContain('data-test="content"');
  });

  it('空列表页返回 200 但无订单项', async () => {
    const res = await fetch(`${site.url}/empty-list`);
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain('/items/');
  });

  it('403 路由返回 403', async () => {
    const res = await fetch(`${site.url}/forbidden`);
    expect(res.status).toBe(403);
  });

  it('500 路由返回 500', async () => {
    const res = await fetch(`${site.url}/server-error`);
    expect(res.status).toBe(500);
  });

  it('含"验证码"的页面正常返回且包含关键词', async () => {
    const res = await fetch(`${site.url}/challenge`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('验证码');
  });

  it('登录页正常返回', async () => {
    const res = await fetch(`${site.url}/login`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('登录');
  });

  it('会话页默认显示已登录，可通过 state 切换为未登录', async () => {
    const ok = await fetch(`${site.url}/session`);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('data-session="ok"');

    site.state.sessionOk = false;
    const notOk = await fetch(`${site.url}/session`);
    expect(await notOk.text()).toContain('data-session="none"');

    site.state.sessionOk = true;
  });

  it('重定向路由 302 到登录页', async () => {
    const res = await fetch(`${site.url}/redirect-to-login`, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
  });

  it('跳外部域名路由 302 到非白名单 host', async () => {
    const res = await fetch(`${site.url}/away`, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('other.example.test');
  });
});
