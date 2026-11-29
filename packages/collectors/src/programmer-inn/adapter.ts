import type { NormalizedOpportunity } from '@os/shared';

import type { RawDetail, RawListItem, SourceAdapter } from '../types';

import { PROGRAMMER_INN_SELECTORS } from './selectors';

// T-13：程序员客栈兼职招聘（job.proginn.com）Adapter。实现进行中。
const JOB_URL_PATTERN =
  /^https?:\/\/job\.proginn\.com\/(?:d|job\/detail)\/([a-f0-9]{6,})(?:[/?#]|$)/;

export function createProgrammerInnAdapter(): SourceAdapter {
  return {
    sourceCode: 'programmer_inn',
    allowedHosts: ['job.proginn.com', 'www.proginn.com'],
    // 站点无独立公开登录页，"登录"按钮指向注册入口；实际采集不需要登录
    loginUrl: 'https://www.proginn.com/user/register',
    loginUrlPattern: /\/user\/(?:login|register)(?:[/?#]|$)/,
    // 站点无验证码页；guards 的关键词检测覆盖
    challengeSelectors: [],
    sessionCheckUrl: 'https://job.proginn.com/job/',
    // 公开可匿名浏览：列表页含职位卡片即视为会话正常
    isLoggedIn: (html) => PROGRAMMER_INN_SELECTORS.listItemCardPattern.test(html),
    parseList: (): RawListItem[] => [],
    parseDetail: (_html: string, pageUrl: string): RawDetail => {
      return {
        externalId: '',
        url: pageUrl,
        title: '',
        descriptionText: '',
        contentText: '',
        sourceClosed: false,
      };
    },
    normalize: (
      _list: RawListItem | null,
      detail: RawDetail,
      _now: Date,
    ): NormalizedOpportunity => {
      return {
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
      };
    },
    parseExternalId: (url) => JOB_URL_PATTERN.exec(url)?.[1] ?? null,
  };
}

export { PROGRAMMER_INN_SELECTORS };
