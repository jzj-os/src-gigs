import { NO_LOGIN_URL_EVIDENCE } from '../login-evidence';
import type { RlSiteAdapter } from '../types';

// 焱云（expert-platform.yanyunai.com）。
// 2026-12-28 未登录现场核对：首页本身就是登录表单（账号 / 手机号两种方式，带滑块验证），
// 地址不随登录状态变化，所以按页面里的登录表单判定未登录；未登录时会话接口 /api/me/ 返回 403。
// 登录后的工作台页面未见实证。

const ALLOWED_HOSTS = ['expert-platform.yanyunai.com',
] as const;

const LOGIN_HTML_PATTERN = /<input[^>]+\bname="username"/;

export function createYanyunAdapter(): RlSiteAdapter {
  return {
    site: 'yanyun',
    allowedHosts: ALLOWED_HOSTS,
    loginUrlPattern: NO_LOGIN_URL_EVIDENCE,
    loginHtmlPattern: LOGIN_HTML_PATTERN,
    challengeSelectors: [],
    entryUrl: 'https://expert-platform.yanyunai.com/',
    // 登录后的项目大厅 / 通知 / 账号识别点未取得实证，保持待验（不采集、不猜 URL）
    identity: null,
    projects: null,
    notices: null,
  };
}
