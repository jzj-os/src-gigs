import type { RlSiteAdapter } from '../types';

// 晓天睿士（www.siriser.com，阿里系）。
//
// 2026-12-27 用全新临时配置、未登录现场核对得到的事实：
//   - /siriser/register 未登录 302 到阿里 SSO：
//     mozi-login.alibaba-inc.com/ssoLogin.htm?APP_NAME=corpus&BACK_URL=…（+86 手机验证码登录）
//   - /siriser/home 是对外宣传页（内容在 alicdn 的 iframe 里）；/notice/notice 未登录跳回首页
// 登录后的工作台、项目大厅、通知列表、账号识别点都未见实证——
// 按 10-rl-monitor.md「缺少实证的路径标为待验，禁止猜 URL」，以下三项保持 null。
// /siriser/register 只用作登录状态探针：未登录会被带走，登录后停在页面本身，不做任何操作。

const HOST = 'www.siriser.com';
// 锚定协议与域名：只有阿里 SSO 这一台主机的登录页才算「被带到登录页」
const SSO_LOGIN_PATH_PATTERN = /^https:\/\/mozi-login\.alibaba-inc\.com\/ssoLogin\.htm/;

export function createSiriserAdapter(): RlSiteAdapter {
  return {
    site: 'siriser',
    // 登录页在另一个域名上：只为了识别「被带到登录页」而放行该主机，
    // 识别发生在域名检查之前（browser/guards 的顺序是 登录页 → 域名）
    allowedHosts: [HOST, 'mozi-login.alibaba-inc.com'],
    loginUrlPattern: SSO_LOGIN_PATH_PATTERN,
    challengeSelectors: [],
    entryUrl: `https://${HOST}/siriser/register`,
    identity: null,
    projects: null,
    notices: null,
  };
}
