import * as cheerio from 'cheerio';

import { textOf } from './identity-text';
import type { RlListParser, RlPageParse } from '../types';

// 晓天睿士（www.siriser.com）专家端。页面结构取自 2026-12-28 登录后的现场核对（只读勘测）：
//   - 入口 /siriser/register 登录后自动到 /siriser/workbench（工作台）
//   - 工作台问候语「你好，××」在 CSS Modules 类名里（形如 _name_2qpg8_54，哈希随版本变，只按前缀匹配）
//   - 「项目中心」/siriser/market：该账号当前是空列表，页面原文
//     「目前暂无符合您擅长领域的项目，请您耐心等待。平台项目均采用一对一定向邀约制。…」
// 非空时的卡片结构没有见过实证：出现内容时报告未知（待现场核对），不猜选择器。
// 路由来自站点公开前端代码里的菜单表（工作台 / 我的项目 / 结算管理 / 项目中心 / 活动中心）。

/** 页面自己的空态文案开头；完整一段约 120 字 */
const EMPTY_TEXT_START = '目前暂无符合您擅长领域的项目';
const MAX_EMPTY_TEXT_LENGTH = 300;
const GREETING_SELECTOR = '[class*="_userInfoCard"] [class*="_name_"]';
const GREETING_PREFIX = /^你好[，,：:\s]*/;

const squash = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** 工作台问候语里的名字；读不到（比如被带回登录页）返回 null */
export function readSiriserIdentity(html: string): string | null {
  const greeting = textOf(html, GREETING_SELECTOR);
  if (greeting === null) return null;
  const name = squash(greeting.replace(GREETING_PREFIX, ''));
  return name === '' ? null : name;
}

export const parseSiriserProjects: RlListParser = (html): RlPageParse => {
  const $ = cheerio.load(html);
  let emptyState = false;
  $('body *').each((_, element) => {
    const text = squash($(element).text());
    // 只认页面自己的那段短文案；出现在长篇正文里不算空态
    if (text.startsWith(EMPTY_TEXT_START) && text.length <= MAX_EMPTY_TEXT_LENGTH) {
      emptyState = true;
      return false;
    }
    return true;
  });
  if (emptyState) return { kind: 'empty' };
  return {
    kind: 'unknown',
    detail: '项目中心不是已核对的空态，也没有核对过的卡片结构：可能出现了项目，待现场核对',
  };
};
