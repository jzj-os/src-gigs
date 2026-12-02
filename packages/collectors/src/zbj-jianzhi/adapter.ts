import * as cheerio from 'cheerio';

import { AppError, cleanText, normalizeTags, parseBudget } from '@os/core';

import { PAGE_STRUCTURE_CHANGED } from '../codes';
import { nextPageUrlOf } from '../pagination';
import type { RawListItem, SourceAdapter } from '../types';

import { ZBJ_JIANZHI_SELECTORS } from './selectors';

// 岗位详情 URL：https://jianzhi.zbj.com/gangwei/<数字id>.html
const GANGWEI_URL_PATTERN = /^https?:\/\/jianzhi\.zbj\.com\/gangwei\/(\d+)\.html/;

function textOrUndefined(text: string): string | undefined {
  const cleaned = cleanText(text);
  return cleaned === '' ? undefined : cleaned;
}

// 平台显示已结束/已关闭/已下线的文案标记；八戒兼职无独立状态接口，
// 以去掉脚本后的 DOM 文本兜底判断（岗位描述中的误报风险接受，见提交说明）
const CLOSED_MARKERS = ['已结束', '已关闭', '已下线'] as const;

const SCRIPT_TAG_PATTERN = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;

function stripScripts(html: string): string {
  return html.replace(SCRIPT_TAG_PATTERN, '');
}

// 列表页有大量 Element Plus 隐藏 DOM 与 <style>，文本只从卡片选择器范围内取
function parseListItems($: cheerio.CheerioAPI, pageUrl: string): RawListItem[] {
  const items: RawListItem[] = [];
  $(ZBJ_JIANZHI_SELECTORS.listItemCard).each((_, element) => {
    const card = $(element);
    const href = card.find(ZBJ_JIANZHI_SELECTORS.listItemTitle).attr('href') ?? '';
    const absoluteUrl = new URL(href, pageUrl).toString();
    const externalId = GANGWEI_URL_PATTERN.exec(absoluteUrl)?.[1];
    const title = cleanText(card.find(ZBJ_JIANZHI_SELECTORS.listItemTitle).text());
    if (externalId === undefined || title === '') return;
    const tags = card
      .find(ZBJ_JIANZHI_SELECTORS.listItemTag)
      .map((_i, tag) => cleanText($(tag).text()))
      .get()
      .filter((tag) => tag !== '');
    items.push({
      externalId,
      url: absoluteUrl,
      title,
      budgetText: textOrUndefined(card.find(ZBJ_JIANZHI_SELECTORS.listItemSalary).text()),
      tags: tags.length > 0 ? tags : undefined,
    });
  });
  return items;
}

// 八戒兼职（jianzhi.zbj.com）Adapter：纯 HTML → 数据，
// 导航、限速与错误处理由通用采集流程负责（06-collector.md §4）。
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
    parseList: (html, pageUrl) => {
      const $ = cheerio.load(html);
      const items = parseListItems($, pageUrl);
      const total = $(ZBJ_JIANZHI_SELECTORS.listItemCard).length;
      // 06 §3：返回 0 项，或超过一半的项缺少 externalId/title 时抛结构变化
      if (items.length === 0 || items.length * 2 < total) {
        throw new AppError(PAGE_STRUCTURE_CHANGED, '页面结构变化，需更新解析器', {
          retryable: false,
        });
      }
      return items;
    },
    parseDetail: (html, pageUrl) => {
      const $ = cheerio.load(html);
      const title = cleanText($(ZBJ_JIANZHI_SELECTORS.detailTitle).text());
      if (title === '') {
        throw new AppError(PAGE_STRUCTURE_CHANGED, '详情页缺少标题，需更新解析器', {
          retryable: false,
        });
      }
      const externalId = GANGWEI_URL_PATTERN.exec(pageUrl)?.[1] ?? '';
      const tags = $(ZBJ_JIANZHI_SELECTORS.detailTags)
        .map((_i, tag) => cleanText($(tag).text()))
        .get()
        .filter((tag) => tag !== '');
      // 职位要求键值对（工作日期/工作时段/工作地点/其他要求）作为标签透出，
      // 补位列表页缺失的发布时间信息（用户需求 2026-12-01）
      const requirements = $('.requirement-item')
        .map((_i, item) => {
          const label = cleanText($(item).find('.req-label').text()).replace(/[：:]$/, '');
          const value = cleanText($(item).find('.req-value').text());
          return label !== '' && value !== '' ? `${label}:${value}` : '';
        })
        .get()
        .filter((pair) => pair !== '');
      const domText = stripScripts(html);
      return {
        externalId,
        url: pageUrl,
        title,
        descriptionText: cleanText($(ZBJ_JIANZHI_SELECTORS.detailDescription).text()),
        contentText: cleanText($(ZBJ_JIANZHI_SELECTORS.detailContent).text()),
        budgetText: textOrUndefined($(ZBJ_JIANZHI_SELECTORS.detailPrice).text()),
        tags: [...tags, ...requirements].length > 0 ? [...tags, ...requirements] : undefined,
        sourceClosed: CLOSED_MARKERS.some((marker) => domText.includes(marker)),
      };
    },
    // 站点不暴露发布时间，now 无需使用（publishedAt 恒为 null）
    normalize: (list, detail) => {
      const budgetText = detail.budgetText ?? list?.budgetText;
      const budget = budgetText === undefined ? null : parseBudget(budgetText);
      return {
        externalId: detail.externalId,
        sourceUrl: detail.url,
        title: detail.title,
        description: detail.descriptionText,
        detailText: detail.contentText,
        budgetMinCents: budget?.minCents ?? null,
        budgetMaxCents: budget?.maxCents ?? null,
        budgetText: budget?.text ?? null,
        durationDays: null,
        publishedAt: null,
        deadlineAt: null,
        tags: normalizeTags([...(list?.tags ?? []), ...(detail.tags ?? [])]),
        sourceClosed: detail.sourceClosed,
      };
    },
    parseExternalId: (url) => GANGWEI_URL_PATTERN.exec(url)?.[1] ?? null,
    // 增量采集：Element UI 分页器，下一页 = 当前 URL page 参数 +1
    parseNextPageUrl: nextPageUrlOf,
  };
}

export { ZBJ_JIANZHI_SELECTORS };
