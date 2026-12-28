import type { RlSiteAdapter } from '../types';

// 一面千识（fellow.meetchances.com）。
// 2026-12-28 未登录现场核对：/home 未登录 302 到 Authing 的 OIDC 登录页
// （meetchances-talent.authing.cn，验证码 / 密码登录）。只放行该主机的登录页路径用于识别未登录。
// 登录后的专家页面未见实证。

const ALLOWED_HOSTS = ['fellow.meetchances.com',
  'meetchances-talent.authing.cn',
] as const;

const LOGIN_URL_PATTERN = /^https:\/\/meetchances-talent\.authing\.cn\/(?:oidc\/auth|login)(?:[/?#]|$)/;

export function createMeetchancesAdapter(): RlSiteAdapter {
  return {
    site: 'meetchances',
    allowedHosts: ALLOWED_HOSTS,
    loginUrlPattern: LOGIN_URL_PATTERN,
    challengeSelectors: [],
    entryUrl: 'https://fellow.meetchances.com/home',
    // 登录后的项目大厅 / 通知 / 账号识别点未取得实证，保持待验（不采集、不猜 URL）
    identity: null,
    projects: null,
    notices: null,
  };
}
