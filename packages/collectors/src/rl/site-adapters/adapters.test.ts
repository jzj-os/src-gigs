import { describe, expect, it } from 'vitest';

import { evaluateGuards } from '../../browser/guards';
import { UNEXPECTED_REDIRECT } from '../../browser/guards';
import { getRlSiteAdapter } from '../adapters';
import { createSiriserAdapter } from './siriser';
import { createTalentsAiAdapter } from './talents-ai';

// 10-rl-monitor.md：适配器里只写有实证的事实。未登录一侧取自 2026-12-27 的现场核对（实际观察到的
// 跳转与地址），登录后一侧取自 2026-12-28；没有实证的部分保持 null（待验），不得凭猜测填写。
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

  it('登录后核对（2026-12-28）：账号识别点在工作台页头，项目列表在项目大厅；通知仍待验', () => {
    const adapter = createTalentsAiAdapter();

    expect(adapter.identity?.url).toBe(adapter.entryUrl);
    expect(adapter.projects?.url).toBe('https://www.talents-ai.com/expert/project-square');
    // 消息中心是点开才加载的抽屉：不点击就读不到，保持待验
    expect(adapter.notices).toBeNull();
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

  it('登录后核对（2026-12-28）：入口自动到工作台，账号识别点取工作台问候语，项目列表在项目中心；通知仍待验', () => {
    const adapter = createSiriserAdapter();

    expect(adapter.identity?.url).toBe(adapter.entryUrl);
    expect(adapter.projects?.url).toBe('https://www.siriser.com/siriser/market');
    // 「全部消息」是点击才打开的面板：不点击就读不到，保持待验
    expect(adapter.notices).toBeNull();
  });
});

describe('RL 站点适配器注册表', () => {
  it('首批两站已登记', () => {
    expect(getRlSiteAdapter('talents_ai')?.site).toBe('talents_ai');
    expect(getRlSiteAdapter('siriser')?.site).toBe('siriser');
  });

  it('清单之外的站点不提供适配器', () => {
    expect(getRlSiteAdapter('unknown')).toBeNull();
    expect(getRlSiteAdapter('linkedin')).toBeNull();
  });
});
