import type { RawDetail, SourceAdapter } from '../types';

import { ZBJ_JIANZHI_SELECTORS } from './selectors';

// 岗位详情 URL：https://jianzhi.zbj.com/gangwei/<数字id>.html
const GANGWEI_URL_PATTERN = /^https?:\/\/jianzhi\.zbj\.com\/gangwei\/(\d+)\.html/;

// 八戒兼职（jianzhi.zbj.com）Adapter 脚手架：行为按红→绿循环逐步填充。
export function createZbjJianzhiAdapter(): SourceAdapter {
  return {
    sourceCode: 'zbj_jianzhi',
    allowedHosts: ['jianzhi.zbj.com'],
    // 匿名可浏览，无独立登录墙；"登录"入口仅用于 guards 的会话过期判定
    loginUrl: 'https://jianzhi.zbj.com/',
    loginUrlPattern: /\/(?:login|register)/i,
    // 同属猪八戒系，站点无独立验证码页；风控关键词由 guards 覆盖
    challengeSelectors: [],
    sessionCheckUrl: 'https://jianzhi.zbj.com/search.html?keyword=AI',
    // 公开可匿名浏览：列表页含职位卡片即视为会话正常
    isLoggedIn: (html) => ZBJ_JIANZHI_SELECTORS.listItemCardPattern.test(html),
    parseList: () => [],
    parseDetail: (_html, pageUrl) => {
      const empty: RawDetail = {
        externalId: '',
        url: pageUrl,
        title: '',
        descriptionText: '',
        contentText: '',
        sourceClosed: false,
      };
      return empty;
    },
    normalize: (_list, detail) => ({
      externalId: detail.externalId,
      sourceUrl: detail.url,
      title: detail.title,
      description: detail.descriptionText,
      detailText: detail.contentText,
      budgetMinCents: null,
      budgetMaxCents: null,
      budgetText: null,
      durationDays: null,
      publishedAt: null,
      deadlineAt: null,
      tags: [],
      sourceClosed: detail.sourceClosed,
    }),
    parseExternalId: (url) => GANGWEI_URL_PATTERN.exec(url)?.[1] ?? null,
  };
}

export { ZBJ_JIANZHI_SELECTORS };
