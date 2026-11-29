import * as cheerio from 'cheerio';

import {
  AppError,
  cleanText,
  normalizeTags,
  parseBudget,
  parseChineseDate,
  parseDuration,
} from '@os/core';

import type { NormalizedOpportunity } from '@os/shared';
import type { RawDetail, RawListItem, SourceAdapter } from '../types';
import { DETAIL_CLOSED, PAGE_STRUCTURE_CHANGED } from '../codes';
import { ZBJ_SELECTORS } from './selectors';

// 需求详情 URL：https://www.zbj.com/xq/<base62>.html（ID 至少 8 位，排除列表页与短路径）
const DETAIL_URL_PATTERN = /^https?:\/\/(?:[^/\s]+\.)?zbj\.com\/xq\/([A-Za-z0-9]{8,})\.html/;

function textOrUndefined(text: string): string | undefined {
  const cleaned = cleanText(text);
  return cleaned === '' ? undefined : cleaned;
}

// 列表页卡片 → RawListItem。无效卡片（缺链接或标题）跳过。
function parseList(html: string, pageUrl: string): RawListItem[] {
  const $ = cheerio.load(html);
  const cards = $(ZBJ_SELECTORS.listItem).toArray();
  const items: RawListItem[] = [];
  $(ZBJ_SELECTORS.listItem).each((_, card) => {
    const $card = $(card);
    const href = $card.find(ZBJ_SELECTORS.itemLink).first().attr('href');
    if (href === undefined || href === '') return;
    const absoluteUrl = new URL(href, pageUrl).toString();
    const externalId = zbjAdapter.parseExternalId(absoluteUrl);
    const title = cleanText($card.find(ZBJ_SELECTORS.itemTitle).text());
    if (externalId === null || title === '') return;
    const payTypes = $card
      .find(ZBJ_SELECTORS.itemPayType)
      .map((_, element) => cleanText($(element).text()))
      .get();
    const labels = $card
      .find(ZBJ_SELECTORS.itemLabel)
      .map((_, element) => cleanText($(element).text()))
      .get();
    items.push({
      externalId,
      url: absoluteUrl,
      title,
      budgetText: textOrUndefined($card.find(ZBJ_SELECTORS.itemBudget).text()),
      publishedText: textOrUndefined($card.find(ZBJ_SELECTORS.itemMark).last().text()),
      statusText: textOrUndefined($card.find(ZBJ_SELECTORS.itemStatus).text()),
      tags: [...payTypes, ...labels],
    });
  });
  // 06 §3：0 项或超过一半的卡片缺 externalId/title → 结构变化
  if (items.length === 0 || items.length * 2 < cards.length) {
    throw new AppError(PAGE_STRUCTURE_CHANGED, '猪八戒列表页结构变化，需更新解析器', {
      retryable: false,
    });
  }
  return items;
}

// 详情页标签分隔（职位技能为逗号分隔列表）
const TAG_SEPARATOR_PATTERN = /[,，]/;
// 开放状态：状态标签非"进行中"（已选标/已结束等）视为平台已关闭
const OPEN_STATUS = '进行中';

// "招标·按项目付费"（详情页）与"招标-按项目付费"（列表页）统一为连字符形式
function canonicalPayType(text: string): string {
  return text.replace(/[·•]/g, '-');
}

// .base-info-row / .detail-info-item → key/value 映射
function readKeyValuePairs(
  $: cheerio.CheerioAPI,
  container: string,
  keySelector: string,
  valueSelector: string,
): Map<string, string> {
  const pairs = new Map<string, string>();
  $(container).each((_, element) => {
    const key = cleanText($(element).find(keySelector).text());
    const value = cleanText($(element).find(valueSelector).text());
    if (key !== '') pairs.set(key, value);
  });
  return pairs;
}

function parseDetail(html: string, pageUrl: string): RawDetail {
  const $ = cheerio.load(html);
  const title = cleanText($(ZBJ_SELECTORS.detailTitle).text());
  if (title === '') {
    // 平台把已关闭需求的详情替换为占位页（列表仍展示该条），按已关闭跳过
    if (cleanText($('body').text()).includes('当前需求已关闭')) {
      throw new AppError(DETAIL_CLOSED, '猪八戒需求已关闭，详情不可查看', { retryable: false });
    }
    throw new AppError(PAGE_STRUCTURE_CHANGED, '猪八戒详情页缺少标题，需更新解析器', {
      retryable: false,
    });
  }
  const statusText = cleanText($(ZBJ_SELECTORS.detailStatus).first().text());
  if (statusText === '') {
    throw new AppError(PAGE_STRUCTURE_CHANGED, '猪八戒详情页缺少状态标签，需更新解析器', {
      retryable: false,
    });
  }
  const rows = readKeyValuePairs(
    $,
    ZBJ_SELECTORS.detailRows,
    ZBJ_SELECTORS.rowTitle,
    ZBJ_SELECTORS.rowValue,
  );
  const infoItems = readKeyValuePairs(
    $,
    ZBJ_SELECTORS.detailInfoItems,
    ZBJ_SELECTORS.infoItemTitle,
    ZBJ_SELECTORS.infoItemValue,
  );
  const description = rows.get('需求描述') ?? '';
  // "招募金额"（雇主/招标布局）与"预算金额"（人才报价布局）两种预算行的兜底顺序
  const budget = rows.get('招募金额') ?? rows.get('预算金额');
  const duration = infoItems.get('雇用时长');
  const deadline = infoItems.get('招募截止日期');
  const skills = (infoItems.get('职位技能') ?? '')
    .split(TAG_SEPARATOR_PATTERN)
    .map((skill) => skill.trim())
    .filter((skill) => skill !== '');
  const payTypeTexts = $(ZBJ_SELECTORS.detailPayType)
    .map((_, element) => cleanText($(element).text()))
    .get();
  const payType = canonicalPayType(payTypeTexts[0] ?? '');
  const publishedText = payTypeTexts[1] ?? '';
  return {
    externalId: zbjAdapter.parseExternalId(pageUrl) ?? '',
    url: pageUrl,
    title,
    descriptionText: description,
    contentText: cleanText($(ZBJ_SELECTORS.detailMain).text()),
    budgetText: textOrUndefined(budget ?? ''),
    durationText: textOrUndefined(duration ?? ''),
    deadlineText: textOrUndefined(deadline ?? ''),
    publishedText: textOrUndefined(publishedText),
    tags: [...(payType === '' ? [] : [payType]), ...skills],
    statusText,
    sourceClosed: statusText !== OPEN_STATUS,
  };
}

// 预算/发布时间取详情优先、列表兜底；"发布"后缀由 parseChineseDate 无法解析，先剥掉
function normalize(list: RawListItem | null, detail: RawDetail, now: Date): NormalizedOpportunity {
  const budgetText = detail.budgetText ?? list?.budgetText;
  const budget = budgetText === undefined ? null : parseBudget(budgetText);
  const publishedText = detail.publishedText ?? list?.publishedText;
  const publishedAt =
    publishedText === undefined ? null : parseChineseDate(publishedText.replace(/发布$/, ''), now);
  return {
    externalId: detail.externalId,
    sourceUrl: detail.url,
    title: detail.title,
    description: detail.descriptionText,
    detailText: detail.contentText,
    budgetMinCents: budget?.minCents ?? null,
    budgetMaxCents: budget?.maxCents ?? null,
    budgetText: budgetText ?? budget?.text ?? null,
    durationDays: detail.durationText === undefined ? null : parseDuration(detail.durationText),
    publishedAt,
    deadlineAt:
      detail.deadlineText === undefined ? null : parseChineseDate(detail.deadlineText, now),
    tags: normalizeTags([...(list?.tags ?? []), ...(detail.tags ?? [])]),
    sourceClosed: detail.sourceClosed,
  };
}

// T-17：猪八戒网 Adapter。按 TDD 循环逐个行为填充。
export const zbjAdapter: SourceAdapter = {
  sourceCode: 'zbj',
  allowedHosts: ['www.zbj.com'],
  // account.zbj.com 登录页；verify.zbj.com 的安全验证页由 guards 的 CHALLENGE_KEYWORDS 命中
  loginUrl: 'https://account.zbj.com/login',
  loginUrlPattern: /account\.zbj\.com\/login(?:[/?#]|$)/,
  challengeSelectors: [],
  sessionCheckUrl: 'https://www.zbj.com/xq/wzkf/',
  isLoggedIn: (html: string): boolean => cheerio.load(html)(ZBJ_SELECTORS.listItem).length > 0,
  parseList,
  parseDetail,
  normalize,
  parseExternalId: (url: string): string | null => DETAIL_URL_PATTERN.exec(url)?.[1] ?? null,
};
