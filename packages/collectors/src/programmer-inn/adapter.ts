import * as cheerio from 'cheerio';

import {
  AppError,
  cleanText,
  normalizeTags,
  parseBudget,
  parseChineseDate,
  parseDuration,
} from '@os/core';

import { PAGE_STRUCTURE_CHANGED } from '../codes';
import { nextPageUrlOf } from '../pagination';
import type { RawListItem, SourceAdapter } from '../types';

import { PROGRAMMER_INN_SELECTORS } from './selectors';

// T-13：程序员客栈兼职招聘（job.proginn.com）Adapter。
// 站点公开可匿名访问（原接单需求大厅已下线）；纯 HTML→数据，导航与限速由采集流程负责。
const JOB_URL_PATTERN =
  /^https?:\/\/job\.proginn\.com\/(?:d|job\/detail)\/([a-f0-9]{6,})(?:[/?#]|$)/;

function textOrUndefined($: cheerio.CheerioAPI, text: string): string | undefined {
  const cleaned = cleanText(text);
  return cleaned === '' ? undefined : cleaned;
}

// 详情页状态在 inline script 的 window.__NUXT__ 里；页面被裁剪或 SSR 结构变化
// 时 script 可能缺失，此时返回 undefined（状态未知，非关闭）。
function extractScriptField(html: string, field: string): string | undefined {
  const match = new RegExp(`${field}:"([^"]*)"`).exec(html);
  return match?.[1] === undefined ? undefined : match[1];
}

function optionalText($: cheerio.CheerioAPI, selector: string): string[] {
  const cleaned = cleanText($(selector).text());
  return cleaned === '' ? [] : [cleaned];
}

const SCRIPT_TAG_PATTERN = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;

function stripScripts(html: string): string {
  return html.replace(SCRIPT_TAG_PATTERN, '');
}

// 平台显示已结束/已关闭/已下线的文案标记（script 缺失时的 DOM 兜底判断）
const CLOSED_MARKERS = ['已结束', '已关闭', '已下线'] as const;

// 列表标签里"1个月/30天/2周"形态的工期标签
const LIST_DURATION_PATTERN = /^(\d+)\s*(个月|周|星期|月|天|日)$/;

// 列表发布时间"11月28日"无年份，转成 parseChineseDate 支持的"11-28"补年
const CN_MONTH_DAY_PATTERN = /^(\d{1,2})月(\d{1,2})日$/;

function listDurationText(list: RawListItem | null): string | undefined {
  return list?.tags?.find((tag) => LIST_DURATION_PATTERN.test(tag));
}

function parsePublishedText(text: string, now: Date): Date | null {
  const monthDay = CN_MONTH_DAY_PATTERN.exec(text);
  const normalized = monthDay === null ? text : `${monthDay[1]}-${monthDay[2] ?? ''}`;
  return parseChineseDate(normalized, now);
}

function parseListItems($: cheerio.CheerioAPI, pageUrl: string): RawListItem[] {
  // 卡片内嵌公司链接是不合法 HTML，parse5 解析后发布时间所在 div.bottomArea
  // 会移出卡片成为兄弟节点（内含一个空的 a.cell 尾片段），按 externalId 关联。
  const publishedByExternalId = collectPublishedText($);
  const byExternalId = new Map<string, RawListItem>();
  $(PROGRAMMER_INN_SELECTORS.listItemCard).each((_, element) => {
    const href = $(element).attr('href') ?? '';
    const absoluteUrl = new URL(href, pageUrl).toString();
    const externalId = JOB_URL_PATTERN.exec(absoluteUrl)?.[1];
    if (externalId === undefined) return;
    const tags = $(element)
      .find(PROGRAMMER_INN_SELECTORS.listItemTag)
      .map((_i, tag) => cleanText($(tag).text()))
      .get()
      .filter((tag) => tag !== '');
    const merged = mergeCardFragment(byExternalId.get(externalId), {
      externalId,
      url: absoluteUrl,
      title: cleanText($(element).find(PROGRAMMER_INN_SELECTORS.listItemTitle).text()),
      budgetText: textOrUndefined(
        $,
        $(element).find(PROGRAMMER_INN_SELECTORS.listItemBudget).text(),
      ),
      publishedText: publishedByExternalId.get(externalId),
      tags: tags.length > 0 ? tags : undefined,
    });
    byExternalId.set(externalId, merged);
  });
  return [...byExternalId.values()].filter((item) => item.title !== '');
}

function collectPublishedText($: cheerio.CheerioAPI): Map<string, string> {
  const publishedByExternalId = new Map<string, string>();
  $(PROGRAMMER_INN_SELECTORS.listItemBottomArea).each((_, area) => {
    const href = $(area).find(PROGRAMMER_INN_SELECTORS.listItemCard).attr('href');
    if (href === undefined) return;
    const externalId = JOB_URL_PATTERN.exec(
      new URL(href, 'https://job.proginn.com').toString(),
    )?.[1];
    const published = textOrUndefined(
      $,
      $(area).find(PROGRAMMER_INN_SELECTORS.listItemPublished).text(),
    );
    if (externalId !== undefined && published !== undefined) {
      publishedByExternalId.set(externalId, published);
    }
  });
  return publishedByExternalId;
}

function mergeCardFragment(existing: RawListItem | undefined, fragment: RawListItem): RawListItem {
  if (existing === undefined) return fragment;
  return {
    externalId: existing.externalId,
    url: existing.url,
    title: existing.title !== '' ? existing.title : fragment.title,
    budgetText: existing.budgetText ?? fragment.budgetText,
    publishedText: existing.publishedText ?? fragment.publishedText,
    tags: existing.tags ?? fragment.tags,
  };
}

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
    parseList: (html, pageUrl) => {
      const $ = cheerio.load(html);
      const items = parseListItems($, pageUrl);
      const total = $(PROGRAMMER_INN_SELECTORS.listItemCard).length;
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
      const title = cleanText($(PROGRAMMER_INN_SELECTORS.detailTitle).text());
      if (title === '') {
        throw new AppError(PAGE_STRUCTURE_CHANGED, '详情页缺少标题，需更新解析器', {
          retryable: false,
        });
      }
      const externalId = JOB_URL_PATTERN.exec(pageUrl)?.[1] ?? '';
      const statusName = extractScriptField(html, 'statusName');
      const workTypeName = extractScriptField(html, 'workTypeName');
      const experienceName = extractScriptField(html, 'experienceName');
      const tags = [
        ...(workTypeName !== undefined ? [workTypeName] : []),
        ...(experienceName !== undefined ? [experienceName] : []),
        ...optionalText($, PROGRAMMER_INN_SELECTORS.detailExperience),
      ];
      const uniqueTags = [...new Set(tags)];
      const scriptPresent = statusName !== undefined;
      const domText = stripScripts(html);
      const domSaysClosed = CLOSED_MARKERS.some((marker) => domText.includes(marker));
      return {
        externalId,
        url: pageUrl,
        title,
        descriptionText: cleanText($(PROGRAMMER_INN_SELECTORS.detailDescription).text()),
        contentText: cleanText($(PROGRAMMER_INN_SELECTORS.detailContent).text()),
        budgetText: textOrUndefined($, $(PROGRAMMER_INN_SELECTORS.detailBudget).text()),
        publishedText: textOrUndefined($, $(PROGRAMMER_INN_SELECTORS.detailPublished).text()),
        tags: uniqueTags.length > 0 ? uniqueTags : undefined,
        statusText: statusName,
        // script 缺失时状态未知：以去 script 的 DOM 文本判断是否已关闭
        sourceClosed: scriptPresent ? statusName !== '开放中' : domSaysClosed,
      };
    },
    normalize: (list, detail, now) => {
      const budgetText = detail.budgetText ?? list?.budgetText;
      const budget = budgetText === undefined ? null : parseBudget(budgetText);
      const durationText = detail.durationText ?? listDurationText(list);
      const publishedText = detail.publishedText ?? list?.publishedText;
      return {
        externalId: detail.externalId,
        sourceUrl: detail.url,
        title: detail.title,
        description: detail.descriptionText,
        detailText: detail.contentText,
        budgetMinCents: budget?.minCents ?? null,
        budgetMaxCents: budget?.maxCents ?? null,
        budgetText: budgetText ?? budget?.text ?? null,
        durationDays: durationText === undefined ? null : parseDuration(durationText),
        publishedAt: publishedText === undefined ? null : parsePublishedText(publishedText, now),
        deadlineAt: null,
        tags: normalizeTags([...(list?.tags ?? []), ...(detail.tags ?? [])]),
        sourceClosed: detail.sourceClosed,
      };
    },
    parseExternalId: (url) => JOB_URL_PATTERN.exec(url)?.[1] ?? null,
    // 增量采集：Element UI 分页器，下一页 = 当前 URL page 参数 +1
    parseNextPageUrl: nextPageUrlOf,
  };
}

export { PROGRAMMER_INN_SELECTORS };
