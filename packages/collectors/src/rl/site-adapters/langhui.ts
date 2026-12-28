import { NO_LOGIN_URL_EVIDENCE } from '../login-evidence';
import type { RlSiteAdapter } from '../types';

// 朗慧（w.langhuiai.com）。
// 2026-12-28 未登录现场核对：/ 302 到 /expert-login，该页同时带公开的项目列表
//（页面写明「无需登录，自由浏览」）。登录后的页面、通知、账号识别点未见实证。

const ALLOWED_HOSTS = ['w.langhuiai.com',
] as const;

export function createLanghuiAdapter(): RlSiteAdapter {
  return {
    site: 'langhui',
    allowedHosts: ALLOWED_HOSTS,
    loginUrlPattern: NO_LOGIN_URL_EVIDENCE,
    challengeSelectors: [],
    entryUrl: 'https://w.langhuiai.com/',
    // 登录后的项目大厅 / 通知 / 账号识别点未取得实证，保持待验（不采集、不猜 URL）
    identity: null,
    projects: null,
    notices: null,
  };
}
