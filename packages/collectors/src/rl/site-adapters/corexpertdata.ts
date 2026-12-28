import { NO_LOGIN_URL_EVIDENCE } from '../login-evidence';
import type { RlSiteAdapter } from '../types';

// 字节专家平台 Xpert（www.corexpertdata.com）。
// 2026-12-28 未登录现场核对：首页是公开介绍页，「登录」是按钮（没有链接地址），
// 登录页、登录后的工作台地址和未登录的判定依据都未见实证。

const ALLOWED_HOSTS = ['www.corexpertdata.com',
] as const;

export function createCorexpertdataAdapter(): RlSiteAdapter {
  return {
    site: 'corexpertdata',
    allowedHosts: ALLOWED_HOSTS,
    loginUrlPattern: NO_LOGIN_URL_EVIDENCE,
    challengeSelectors: [],
    entryUrl: 'https://www.corexpertdata.com/',
    // 登录后的项目大厅 / 通知 / 账号识别点未取得实证，保持待验（不采集、不猜 URL）
    identity: null,
    projects: null,
    notices: null,
  };
}
