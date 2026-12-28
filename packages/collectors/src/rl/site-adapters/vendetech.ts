import type { RlSiteAdapter } from '../types';

// 文德数慧（app-prod.vendetech.com:9443，平台要求 Edge）。
// 2026-12-28 用本机 Edge 未登录现场核对：/ → /admin/ → /login?callback（账号密码登录）。
// 链接须保留 9443 端口。登录后的页面未见实证。

const ALLOWED_HOSTS = ['app-prod.vendetech.com',
] as const;

const LOGIN_URL_PATTERN = /^https:\/\/app-prod\.vendetech\.com:9443\/login(?:[/?#]|$)/;

export function createVendetechAdapter(): RlSiteAdapter {
  return {
    site: 'vendetech',
    allowedHosts: ALLOWED_HOSTS,
    loginUrlPattern: LOGIN_URL_PATTERN,
    challengeSelectors: [],
    entryUrl: 'https://app-prod.vendetech.com:9443/',
    // 登录后的项目大厅 / 通知 / 账号识别点未取得实证，保持待验（不采集、不猜 URL）
    identity: null,
    projects: null,
    notices: null,
  };
}
