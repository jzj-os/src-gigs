import * as cheerio from 'cheerio';

import type { RlItemDraft, RlListParser, RlSiteAdapter } from '../types';

// 模拟 RL 站点的适配器。页面结构由 ./server.ts 定义，两者用 data-rl 属性约定；
// 内容为虚构数据，不出现真实平台。解析器示范了设计要求的做法：只用稳定属性选择器，
// 通知只读列表的标题、预览、未读标记，不进入详情页。
export const RL_MOCK_SELECTORS = {
  identity: '[data-user]',
  list: '[data-rl="list"]',
  empty: '[data-rl="empty"]',
  notice: '[data-rl="notice"]',
  noticeTitle: '[data-rl="title"]',
  noticePreview: '[data-rl="preview"]',
  project: '[data-rl="project"]',
  projectTitle: '[data-rl="title"]',
  projectState: '[data-rl="state"]',
  next: '[data-rl="next"]',
} as const;

const text = (value: string): string => value.replace(/\s+/g, ' ').trim();

function listResult(
  $: cheerio.CheerioAPI,
  pageUrl: string,
  collect: () => { items: RlItemDraft[]; nextPage: string | null },
) {
  if ($(RL_MOCK_SELECTORS.empty).length > 0) return { kind: 'empty' as const };
  const { items, nextPage } = collect();
  // 既没有列表容器也没有空态：骨架屏或改版
  if (items.length === 0 && $(RL_MOCK_SELECTORS.list).length === 0) {
    return { kind: 'unknown' as const, detail: '页面既没有列表也没有明确的空态' };
  }
  return {
    kind: 'items' as const,
    items,
    nextPage: nextPage === null ? null : new URL(nextPage, pageUrl).toString(),
  };
}

function nextPageOf($: cheerio.CheerioAPI): string | null {
  return $(RL_MOCK_SELECTORS.next).attr('href') ?? null;
}

const parseNotices: RlListParser = (html, pageUrl) => {
  const $ = cheerio.load(html);
  return listResult($, pageUrl, () => ({
    items: $(RL_MOCK_SELECTORS.notice)
      .map((_, element) => ({
        id: $(element).attr('data-id') ?? '',
        title: text($(element).find(RL_MOCK_SELECTORS.noticeTitle).text()),
        url: null,
        summary: text($(element).find(RL_MOCK_SELECTORS.noticePreview).text()),
        unread: $(element).attr('data-unread') === 'true',
      }))
      .get(),
    nextPage: nextPageOf($),
  }));
};

const RAW_STATE: Readonly<Record<string, string>> = {
  open: '可报名',
  full: '已满',
  upcoming: '待开放',
  restricted: '资格受限',
};

const parseProjects: RlListParser = (html, pageUrl) => {
  const $ = cheerio.load(html);
  return listResult($, pageUrl, () => ({
    items: $(RL_MOCK_SELECTORS.project)
      .map((_, element) => {
        const state = $(element).attr('data-state') ?? 'unknown';
        return {
          id: $(element).attr('data-id') ?? '',
          title: text($(element).find(RL_MOCK_SELECTORS.projectTitle).text()),
          url: null,
          state,
          rawState: RAW_STATE[state] ?? null,
          deadline: null,
        };
      })
      .get(),
    nextPage: nextPageOf($),
  }));
};

export function createMockRlAdapter(baseUrl: string): RlSiteAdapter {
  return {
    site: 'talents_ai',
    allowedHosts: ['127.0.0.1'],
    loginUrlPattern: /\/login(?:[/?#]|$)/,
    challengeSelectors: ['.captcha-box'],
    entryUrl: `${baseUrl}/expert/dashboard`,
    identity: {
      url: `${baseUrl}/expert/dashboard`,
      read: (html) => /data-user="([^"]+)"/.exec(html)?.[1] ?? null,
    },
    notices: { url: `${baseUrl}/expert/notices`, parse: parseNotices },
    projects: { url: `${baseUrl}/expert/projects?page=1`, parse: parseProjects },
  };
}
