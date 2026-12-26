import { describe, expect, it } from 'vitest';

import { evaluateGuards } from '../../browser/guards';
import { UNEXPECTED_REDIRECT } from '../../browser/guards';
import { getRlSiteAdapter } from '../adapters';
import { createSiriserAdapter } from './siriser';
import { createTalentsAiAdapter } from './talents-ai';

// 10-rl-monitor.md：适配器里只写有实证的事实。这里的用例取自 2026-12-27 未登录现场核对
// 实际观察到的跳转与地址；登录后才能看到的部分保持 null（待验），不得凭猜测填写。
const guard = (finalUrl: string, adapter = createTalentsAiAdapter()) => ({
  httpStatus: 200,
  finalUrl,
  bodyText: '',
  challengeSelectorHit: null,
  allowedHosts: adapter.allowedHosts,
  loginUrlPattern: adapter.loginUrlPattern,
});

describe('TalentsAI 适配器', () => {
  it('入口是站点公开代码引用的专家区首页', () => {
    expect(createTalentsAiAdapter().entryUrl).toBe('https://www.talents-ai.com/expert/dashboard');
  });

  it('未登录被带到的登录页判定为未登录（实测最终地址）', () => {
    expect(() =>
      evaluateGuards(guard('https://www.talents-ai.com/login?redirect=/expert/dashboard')),
    ).toThrow(expect.objectContaining({ code: 'SESSION_EXPIRED' }));
    expect(() =>
      evaluateGuards(guard('https://www.talents-ai.com/expert/dashboard')),
    ).not.toThrow();
  });

  it('项目大厅、通知、账号识别点未经登录后核对：保持待验（null）', () => {
    const adapter = createTalentsAiAdapter();

    expect(adapter.projects).toBeNull();
    expect(adapter.notices).toBeNull();
    expect(adapter.identity).toBeNull();
  });

  it('跳到站外其他域名仍视为未知跳转', () => {
    expect(() => evaluateGuards(guard('https://evil-talents-ai.com/login'))).toThrow(
      expect.objectContaining({ code: UNEXPECTED_REDIRECT }),
    );
  });
});

describe('晓天睿士 适配器', () => {
  it('入口只用作登录状态探针', () => {
    expect(createSiriserAdapter().entryUrl).toBe('https://www.siriser.com/siriser/register');
  });

  it('被带到阿里 SSO 登录页判定为未登录（实测 302 目标）', () => {
    const sso =
      'https://mozi-login.alibaba-inc.com/ssoLogin.htm?APP_NAME=corpus&BACK_URL=https%3A%2F%2Fwww.siriser.com%2Fsiriser%2Fregister';

    expect(() => evaluateGuards(guard(sso, createSiriserAdapter()))).toThrow(
      expect.objectContaining({ code: 'SESSION_EXPIRED' }),
    );
    expect(() =>
      evaluateGuards(guard('https://www.siriser.com/siriser/home', createSiriserAdapter())),
    ).not.toThrow();
  });

  it('登录后的部分保持待验（null）', () => {
    const adapter = createSiriserAdapter();

    expect(adapter.projects).toBeNull();
    expect(adapter.notices).toBeNull();
    expect(adapter.identity).toBeNull();
  });
});

describe('RL 站点适配器注册表', () => {
  it('首批两站已登记', () => {
    expect(getRlSiteAdapter('talents_ai')?.site).toBe('talents_ai');
    expect(getRlSiteAdapter('siriser')?.site).toBe('siriser');
  });

  it.each([
    'yanyun',
    'meetchances',
    'vendetech',
    'corexpertdata',
    'experthub',
    'langhui',
    'unknown',
  ])('尚未现场核对的站点 %s 不提供适配器', (site) => {
    expect(getRlSiteAdapter(site)).toBeNull();
  });
});
