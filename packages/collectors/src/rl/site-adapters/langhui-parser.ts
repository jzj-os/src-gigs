import * as cheerio from 'cheerio';

import { shanghaiIso, type RlItemState } from '@os/shared';

import type { RlListParser, RlPageParse, RlProjectDraft } from '../types';

// 朗慧（w.langhuiai.com）公开项目列表的解析。页面结构取自 2026-12-28 的现场核对：
// 服务端渲染的 article.pp-card，一页列出全部项目（无分页），卡片自带编号、状态徽标、
// 方向、截止日期；页面用 .pp-results 显示「筛选结果 · N」。
// 只读卡片上的文字与链接，不进入「查看项目」详情页，更不碰「报名参与」按钮。

export const LANGHUI_SELECTORS = {
  catalog: 'section.pp-catalog',
  card: 'article.pp-card',
  number: '.pp-card-number',
  badge: '.pp-badge',
  domain: '.pp-domain',
  title: 'h3 a',
  date: '.pp-card-date strong',
  results: '.pp-results',
} as const;

const SITE_ORIGIN = 'https://w.langhuiai.com';
const MAX_TITLE_LENGTH = 500;
const MAX_DIRECTION_LENGTH = 100;
// 只写页面上实际见过的两种徽标；其余（如筛选里的「项目进行中」）未见过原文，不推断
const STATE_BY_BADGE: Readonly<Record<string, RlItemState>> = {
  开放报名: 'open',
  报名已截止: 'closed',
};
const CHINESE_DATE = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/;
const TRAILING_NUMBER = /(\d+)\s*$/;
const END_OF_DAY_UTC_HOUR = 15; // 上海时间 23:59:59

const squash = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** 页面只给日期：按该日最后一秒（上海时间）记；「待确认」等不是日期的留空 */
function deadlineOf(text: string): string | null {
  const matched = CHINESE_DATE.exec(text);
  if (matched === null) return null;
  const [, year, month, day] = matched;
  return shanghaiIso(
    new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), END_OF_DAY_UTC_HOUR, 59, 59)),
  );
}

function toDraft($: cheerio.CheerioAPI, index: number): RlProjectDraft | null {
  const card = $(LANGHUI_SELECTORS.card).eq(index);
  const id = squash(card.find(LANGHUI_SELECTORS.number).text());
  const title = squash(card.find(LANGHUI_SELECTORS.title).text()).slice(0, MAX_TITLE_LENGTH);
  const href = card.find(LANGHUI_SELECTORS.title).attr('href');
  // 缺编号、标题或详情链接的卡片无法稳定识别
  if (id === '' || title === '' || href === undefined) return null;
  const badge = squash(card.find(LANGHUI_SELECTORS.badge).text());
  const direction = squash(card.find(LANGHUI_SELECTORS.domain).text()).slice(0, MAX_DIRECTION_LENGTH);
  return {
    id,
    title,
    url: new URL(href, SITE_ORIGIN).toString(),
    state: STATE_BY_BADGE[badge] ?? 'unknown',
    rawState: badge === '' ? null : badge,
    deadline: deadlineOf(squash(card.find(LANGHUI_SELECTORS.date).text())),
    direction: direction === '' ? null : direction,
  };
}

/** 页面自己显示的结果计数（「筛选结果 · 12」的 12）；没有该元素时为 null */
function resultCountOf($: cheerio.CheerioAPI): number | null {
  const counter = $(LANGHUI_SELECTORS.results);
  if (counter.length === 0) return null;
  const matched = TRAILING_NUMBER.exec(squash(counter.text()));
  return matched === null ? null : Number(matched[1]);
}

export const parseLanghuiProjects: RlListParser = (html): RlPageParse => {
  const $ = cheerio.load(html);
  if ($(LANGHUI_SELECTORS.catalog).length === 0) {
    return { kind: 'unknown', detail: '页面改版：未找到项目目录区' };
  }
  const cards = $(LANGHUI_SELECTORS.card);
  // 没有见过这个站点的空态，所以没有卡片时不能断言「没有项目」
  if (cards.length === 0) {
    return { kind: 'unknown', detail: '未看到项目卡片，也未观察到明确的空态' };
  }
  const drafts: RlProjectDraft[] = [];
  cards.each((index) => {
    const draft = toDraft($, index);
    if (draft !== null) drafts.push(draft);
  });
  const shown = resultCountOf($);
  const complete = drafts.length === cards.length && (shown === null || shown === cards.length);
  if (!complete) {
    return {
      kind: 'unknown',
      detail: `卡片数与页面结果计数不一致（可识别卡片 ${drafts.length}，页面卡片 ${cards.length}，结果计数 ${shown ?? '无'}）：可能有未核对的分页或筛选`,
    };
  }
  return { kind: 'items', items: drafts, nextPage: null };
};
