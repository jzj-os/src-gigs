import { NO_LOGIN_URL_EVIDENCE } from '../login-evidence';
import type { RlSiteAdapter } from '../types';

// ExpertHub 智囊团（experthub.tencent.com）。
// 2026-12-28 未登录现场核对：首页是公开介绍页，站内链接全是页内锚点，
// 登录页、登录后的工作台地址和未登录的判定依据都未见实证。

const ALLOWED_HOSTS = ['experthub.tencent.com',
] as const;

export function createExperthubAdapter(): RlSiteAdapter {
  return {
    site: 'experthub',
    allowedHosts: ALLOWED_HOSTS,
    loginUrlPattern: NO_LOGIN_URL_EVIDENCE,
    challengeSelectors: [],
    entryUrl: 'https://experthub.tencent.com/',
    // 登录后的项目大厅 / 通知 / 账号识别点未取得实证，保持待验（不采集、不猜 URL）
    identity: null,
    projects: null,
    notices: null,
  };
}
