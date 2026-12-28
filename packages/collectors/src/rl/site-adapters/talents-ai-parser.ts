import * as cheerio from 'cheerio';

import type { RlItemState } from '@os/shared';

import type { RlListParser, RlPageParse, RlProjectDraft } from '../types';

// TalentsAI 项目大厅（/expert/project-square）的解析。页面结构取自 2026-12-28 登录后的现场核对：
//   .project-list > .project-grid > article.project-card
//   卡片：h2 标题（article 的 aria-label 相同）、.card-status 状态标签、.project-summary、
//         .reward-line 报酬、主操作按钮（观察到「申请项目」）。
// 卡片上没有项目业务 ID、没有详情链接、没有截止时间：身份键由标题回退生成（见 item-key.ts）。
// 没有见过它的空态与分页：看不到卡片、或列表区出现分页控件时报告未知。
// 只读卡片上的文字；「申请项目」「邀请行业专家」等按钮一律不碰。

export const TALENTS_SELECTORS = {
  list: '.project-list',
  card: 'article.project-card',
  title: 'h2',
  status: '.card-status .tag__label',
  summary: '.project-summary',
  reward: '.reward-line',
  /** 卡片的主操作按钮：只读它的文字 */
  action: 'button.button--primary',
  /** 列表区内、卡片之外的点击目标（用来发现没核对过的分页 / 加载更多） */
  outsideCardTargets: 'a[href], button',
} as const;

const MAX_TITLE_LENGTH = 500;
const MAX_RAW_STATE_LENGTH = 100;
const MAX_REWARD_LENGTH = 100;
// 只认现场见过的这一种：主操作写着「申请项目」即该项目正在接受申请
const OPEN_ACTION = '申请项目';
const OPEN_STATE: RlItemState = 'open';
const PAGINATION_TEXT = /加载更多|查看更多|下一页|上一页|尾页|末页|后一页|前一页/;

const squash = (value: string): string => value.replace(/\s+/g, ' ').trim();
const clip = (value: string, max: number): string => (value === '' ? '' : value.slice(0, max));

function toDraft($: cheerio.CheerioAPI, index: number): RlProjectDraft | null {
  const card = $(TALENTS_SELECTORS.card).eq(index);
  const title = clip(squash(card.find(TALENTS_SELECTORS.title).first().text()), MAX_TITLE_LENGTH);
  // 缺标题的卡片无法稳定识别（身份键靠标题回退）
  if (title === '') return null;
  const status = squash(card.find(TALENTS_SELECTORS.status).first().text());
  const action = squash(card.find(TALENTS_SELECTORS.action).first().text());
  const rawState = status === '' ? action : status;
  const reward = clip(
    squash(card.find(TALENTS_SELECTORS.reward).first().text()),
    MAX_REWARD_LENGTH,
  );
  return {
    id: null,
    title,
    url: null,
    state: action === OPEN_ACTION ? OPEN_STATE : 'unknown',
    rawState: rawState === '' ? null : clip(rawState, MAX_RAW_STATE_LENGTH),
    deadline: null,
    reward: reward === '' ? null : reward,
  };
}

/** 列表区内、卡片之外是否有分页 / 加载更多一类的控件（没有核对过，不能当作已读全） */
function hasUnhandledPaging($: cheerio.CheerioAPI): boolean {
  let found = false;
  $(TALENTS_SELECTORS.list)
    .find(TALENTS_SELECTORS.outsideCardTargets)
    .each((_, element) => {
      const insideCard = $(element).parents(TALENTS_SELECTORS.card).length > 0;
      if (!insideCard && PAGINATION_TEXT.test(squash($(element).text()))) found = true;
    });
  return found;
}

export const parseTalentsProjects: RlListParser = (html): RlPageParse => {
  const $ = cheerio.load(html);
  if ($(TALENTS_SELECTORS.list).length === 0) {
    return { kind: 'unknown', detail: '页面改版：未找到项目列表区' };
  }
  const cardCount = $(TALENTS_SELECTORS.card).length;
  // 没有见过这个站点的空态，所以没有卡片时不能断言「没有项目」
  if (cardCount === 0) {
    return { kind: 'unknown', detail: '未看到项目卡片，也未观察到明确的空态' };
  }
  if (hasUnhandledPaging($)) {
    return { kind: 'unknown', detail: '列表区出现了未核对的分页 / 加载更多控件' };
  }
  const drafts: RlProjectDraft[] = [];
  for (let index = 0; index < cardCount; index += 1) {
    const draft = toDraft($, index);
    if (draft !== null) drafts.push(draft);
  }
  if (drafts.length !== cardCount) {
    return {
      kind: 'unknown',
      detail: `有 ${cardCount - drafts.length} 张卡片读不出标题，列表可能已改版`,
    };
  }
  return { kind: 'items', items: drafts, nextPage: null };
};
