import * as cheerio from 'cheerio';

import {
  cleanText,
  normalizeTags,
  parseBudget,
  parseChineseDate,
  parseDuration,
  AppError,
} from '@os/core';

import { PAGE_STRUCTURE_CHANGED } from '../codes';
import type { NormalizedOpportunity } from '@os/shared';
import type { RawDetail, RawListItem, SourceAdapter } from '../types';

// 06 §9：模拟站点 Adapter。页面结构由 ./server.ts 定义，两者用
// data-test 属性约定。内容为脱敏的虚构数据，不出现真实平台。
export const TEST_SITE_SELECTORS = {
  list: '[data-test="list"]',
  item: '[data-test="item"]',
  itemLink: '[data-test="item-link"]',
  itemTitle: '[data-test="item-title"]',
  itemBudget: '[data-test="item-budget"]',
  title: '[data-test="title"]',
  description: '[data-test="description"]',
  budget: '[data-test="budget"]',
  duration: '[data-test="duration"]',
  deadline: '[data-test="deadline"]',
  published: '[data-test="published"]',
  content: '[data-test="content"]',
  closed: '[data-test="closed"]',
} as const;

const ITEM_URL_PATTERN = /\/items\/(\d+)/;

export function createTestSiteAdapter(baseUrl: string): SourceAdapter {
  // 只匹配本站订单 URL（06 §3：非本平台订单 URL 返回 null）
  const parseExternalId = (url: string): string | null => {
    let host: string;
    try {
      host = new URL(url).hostname;
    } catch {
      return null;
    }
    if (host !== '127.0.0.1') return null;
    return ITEM_URL_PATTERN.exec(url)?.[1] ?? null;
  };

  const parseList = (html: string, pageUrl: string): RawListItem[] => {
    const $ = cheerio.load(html);
    const items: RawListItem[] = [];
    $(TEST_SITE_SELECTORS.item).each((_, element) => {
      const href = $(element).find(TEST_SITE_SELECTORS.itemLink).attr('href') ?? '';
      const title = cleanText($(element).find(TEST_SITE_SELECTORS.itemTitle).text());
      const absoluteUrl = new URL(href, pageUrl).toString();
      const externalId = parseExternalId(absoluteUrl);
      if (externalId === null || title === '') return;
      items.push({
        externalId,
        url: absoluteUrl,
        title,
        budgetText: textOrUndefined($, $(element).find(TEST_SITE_SELECTORS.itemBudget).text()),
      });
    });
    const total = $(TEST_SITE_SELECTORS.item).length;
    if (items.length === 0 || items.length * 2 < total) {
      throw new AppError(PAGE_STRUCTURE_CHANGED, '页面结构变化，需更新解析器', {
        retryable: false,
      });
    }
    return items;
  };

  const parseDetail = (html: string, pageUrl: string): RawDetail => {
    const $ = cheerio.load(html);
    const title = cleanText($(TEST_SITE_SELECTORS.title).text());
    if (title === '') {
      throw new AppError(PAGE_STRUCTURE_CHANGED, '详情页缺少标题，需更新解析器', {
        retryable: false,
      });
    }
    const externalId = ITEM_URL_PATTERN.exec(pageUrl)?.[1] ?? '';
    return {
      externalId,
      url: pageUrl,
      title,
      descriptionText: cleanText($(TEST_SITE_SELECTORS.description).text()),
      contentText: cleanText($(TEST_SITE_SELECTORS.content).text()),
      budgetText: textOrUndefined($, $(TEST_SITE_SELECTORS.budget).text()),
      durationText: textOrUndefined($, $(TEST_SITE_SELECTORS.duration).text()),
      deadlineText: textOrUndefined($, $(TEST_SITE_SELECTORS.deadline).text()),
      publishedText: textOrUndefined($, $(TEST_SITE_SELECTORS.published).text()),
      sourceClosed: $(TEST_SITE_SELECTORS.closed).length > 0,
    };
  };

  const normalize = (
    list: RawListItem | null,
    detail: RawDetail,
    now: Date,
  ): NormalizedOpportunity => {
    const budget = detail.budgetText === undefined ? null : parseBudget(detail.budgetText);
    return {
      externalId: detail.externalId,
      sourceUrl: detail.url,
      title: detail.title,
      description: detail.descriptionText,
      detailText: detail.contentText,
      budgetMinCents: budget?.minCents ?? null,
      budgetMaxCents: budget?.maxCents ?? null,
      budgetText: detail.budgetText ?? budget?.text ?? null,
      durationDays: detail.durationText === undefined ? null : parseDuration(detail.durationText),
      publishedAt:
        detail.publishedText === undefined ? null : parseChineseDate(detail.publishedText, now),
      deadlineAt:
        detail.deadlineText === undefined ? null : parseChineseDate(detail.deadlineText, now),
      tags: normalizeTags([...(list?.tags ?? []), ...(detail.tags ?? [])]),
      sourceClosed: detail.sourceClosed,
    };
  };

  return {
    sourceCode: 'test_site',
    allowedHosts: ['127.0.0.1'],
    loginUrl: `${baseUrl}/login`,
    loginUrlPattern: /\/login(?:[/?#]|$)/,
    challengeSelectors: ['.captcha-box', '[data-test="challenge"]'],
    sessionCheckUrl: `${baseUrl}/session`,
    isLoggedIn: (html) => html.includes('data-session="ok"'),
    parseList,
    parseDetail,
    normalize,
    parseExternalId,
  };
}

function textOrUndefined($: cheerio.CheerioAPI, text: string): string | undefined {
  const cleaned = cleanText(text);
  return cleaned === '' ? undefined : cleaned;
}
