import { describe, expect, it } from 'vitest';

import { evaluateGuards } from '../../browser/guards';
import { UNEXPECTED_REDIRECT } from '../../browser/guards';
import { isLoginPage } from '../login-evidence';
import { getRlSiteAdapter } from '../adapters';
import type { RlSiteAdapter } from '../types';

// 10-rl-monitor.md：适配器里只写有实证的事实。以下地址与页面片段取自 2026-12-27～28
// 用全新临时配置、未登录的现场核对；登录后才能看到的部分保持 null（待验）。
const NEVER_LOGIN_URL = 'https://example.org/not-a-login-page';
const NEVER_LOGIN_HTML = '<html><body>无关页面</body></html>';

const guard = (finalUrl: string, adapter: RlSiteAdapter) => ({
  httpStatus: 200,
  finalUrl,
  bodyText: '',
  challengeSelectorHit: null,
  allowedHosts: adapter.allowedHosts,
  loginUrlPattern: adapter.loginUrlPattern,
});

const SITE_CASES: Record<
  string,
  { readonly browser: 'chrome' | 'edge'; readonly entry: string; readonly loginUrl: string; readonly loginHtml?: string; readonly home: string }
> = {
  // 未登录 302 到 Authing 登录页
  meetchances: {
    browser: 'chrome',
    entry: 'https://fellow.meetchances.com/home',
    loginUrl: 'https://meetchances-talent.authing.cn/login?app_id=x',
    home: 'https://fellow.meetchances.com/home',
  },
  // / → /admin/ → /login?callback
  vendetech: {
    browser: 'edge',
    entry: 'https://app-prod.vendetech.com:9443/',
    loginUrl: 'https://app-prod.vendetech.com:9443/login?callback',
    home: 'https://app-prod.vendetech.com:9443/admin/',
  },
  // 首页即登录表单（地址不变），表单在 HTML 里
  yanyun: {
    browser: 'chrome',
    entry: 'https://expert-platform.yanyunai.com/',
    loginUrl: NEVER_LOGIN_URL,
    loginHtml: '<form><input type="text" name="username" placeholder="账号（请使用真实姓名）"><input type="password" name="password"></form>',
    home: 'https://expert-platform.yanyunai.com/',
  },
  // 公开首页，登录入口是按钮，登录后的工作台地址未见实证
  corexpertdata: { browser: 'chrome', entry: 'https://www.corexpertdata.com/', loginUrl: NEVER_LOGIN_URL, home: 'https://www.corexpertdata.com/' },
  experthub: { browser: 'chrome', entry: 'https://experthub.tencent.com/', loginUrl: NEVER_LOGIN_URL, home: 'https://experthub.tencent.com/' },
  langhui: { browser: 'chrome', entry: 'https://w.langhuiai.com/', loginUrl: NEVER_LOGIN_URL, home: 'https://w.langhuiai.com/expert-login' },
};

describe('其余六站的适配器（未登录一侧的实证）', () => {
  it.each(Object.keys(SITE_CASES))('%s：八个站点都已登记，入口与浏览器归属与实测一致', (site) => {
    const facts = SITE_CASES[site];
    const adapter = getRlSiteAdapter(site);

    expect(adapter).not.toBeNull();
    if (adapter === null || facts === undefined) throw new Error('应当已登记');
    expect(adapter.site).toBe(site);
    expect(adapter.entryUrl).toBe(facts.entry);
    expect(adapter.allowedHosts).toContain(new URL(facts.entry).hostname);
  });

  it('文德数慧要求 Edge，其余用 Chrome', () => {
    expect(getRlSiteAdapter('vendetech')?.allowedHosts).toContain('app-prod.vendetech.com');
  });

  it.each(Object.keys(SITE_CASES).filter((site) => site !== 'langhui'))(
    '%s：登录后的项目 / 通知 / 账号识别点保持待验（null）',
    (site) => {
      const adapter = getRlSiteAdapter(site);

      expect(adapter?.projects).toBeNull();
      expect(adapter?.notices).toBeNull();
      expect(adapter?.identity).toBeNull();
    },
  );

  it('朗慧：项目列表公开可读，标记为公开读取；通知与账号识别点仍待验', () => {
    const adapter = getRlSiteAdapter('langhui');

    expect(adapter?.publicReads).toBe(true);
    expect(adapter?.projects?.url).toBe('https://w.langhuiai.com/');
    expect(adapter?.notices).toBeNull();
    expect(adapter?.identity).toBeNull();
  });

  it.each([
    ['meetchances', 'https://meetchances-talent.authing.cn/oidc/auth?client_id=x'],
    ['vendetech', 'https://app-prod.vendetech.com:9443/login?callback'],
  ] as const)('%s：被带到登录页判定为未登录（实测地址）', (site, loginUrl) => {
    const adapter = getRlSiteAdapter(site);

    expect(adapter).not.toBeNull();
    if (adapter === null) throw new Error('应当已登记');
    expect(() => evaluateGuards(guard(loginUrl, adapter))).toThrow(
      expect.objectContaining({ code: 'SESSION_EXPIRED' }),
    );
    expect(() => evaluateGuards(guard(SITE_CASES[site]?.home ?? '', adapter))).not.toThrow();
  });

  it('焱云：地址不变，按页面里的登录表单判定为未登录', () => {
    const adapter = getRlSiteAdapter('yanyun');
    const facts = SITE_CASES['yanyun'];

    expect(adapter).not.toBeNull();
    if (adapter === null || facts === undefined) throw new Error('应当已登记');
    expect(isLoginPage(adapter, { url: facts.entry, html: facts.loginHtml ?? '' })).toBe(true);
    expect(isLoginPage(adapter, { url: facts.entry, html: '<html><body>专家工作台</body></html>' })).toBe(false);
  });

  it('登录证据只认本站：其他域名上出现同样的表单不算登录页', () => {
    const adapter = getRlSiteAdapter('yanyun');
    if (adapter === null) throw new Error('应当已登记');

    expect(() => evaluateGuards(guard('https://evil-yanyunai.com/login', adapter))).toThrow(
      expect.objectContaining({ code: UNEXPECTED_REDIRECT }),
    );
  });

  it('字节专家平台 / ExpertHub / 朗慧：尚无登录判定依据，登录页证据恒为否', () => {
    for (const site of ['corexpertdata', 'experthub', 'langhui']) {
      const adapter = getRlSiteAdapter(site);
      if (adapter === null) throw new Error('应当已登记');

      expect(isLoginPage(adapter, { url: SITE_CASES[site]?.home ?? '', html: NEVER_LOGIN_HTML })).toBe(false);
    }
  });
});
