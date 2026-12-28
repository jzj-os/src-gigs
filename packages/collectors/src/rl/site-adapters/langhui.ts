import { NO_LOGIN_URL_EVIDENCE } from '../login-evidence';
import type { RlSiteAdapter } from '../types';

import { LANGHUI_SELECTORS, parseLanghuiProjects } from './langhui-parser';

// 朗慧（w.langhuiai.com）。
// 2026-12-28 未登录现场核对：/ 302 到 /expert-login，该页同时带公开的项目列表
//（页面写明「无需登录，自由浏览」：服务端渲染的 article.pp-card，一页列出全部项目，
// 无分页；卡片含编号、状态徽标、方向、截止日期）。
// 所以项目栏目不依赖登录态，以匿名方式读取；通知与账号识别点未见实证，保持待验。
// 没有未登录的判定依据（未登录时地址是 /expert-login，登录后的地址未知）。

const ALLOWED_HOSTS = ['w.langhuiai.com'] as const;

export function createLanghuiAdapter(): RlSiteAdapter {
  return {
    site: 'langhui',
    allowedHosts: ALLOWED_HOSTS,
    loginUrlPattern: NO_LOGIN_URL_EVIDENCE,
    challengeSelectors: [],
    entryUrl: 'https://w.langhuiai.com/',
    identity: null,
    publicReads: true,
    projects: { url: 'https://w.langhuiai.com/', parse: parseLanghuiProjects },
    // 通知入口与账号识别点未取得实证，保持待验（不采集、不猜 URL）
    notices: null,
  };
}

export { LANGHUI_SELECTORS };
