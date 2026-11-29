import * as cheerio from 'cheerio';

import type { NormalizedOpportunity } from '@os/shared';

import type { RawDetail, SourceAdapter } from '../types';
import { ZBJ_SELECTORS } from './selectors';

// 需求详情 URL：https://www.zbj.com/xq/<base62>.html（至少 8 位，排除列表页与短路径）
const DETAIL_URL_PATTERN = /^https?:\/\/(?:[^/\s]+\.)?zbj\.com\/xq\/([A-Za-z0-9]{8,})\.html/;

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
  parseList: () => [],
  parseDetail: (): RawDetail => {
    throw new Error('未实现');
  },
  normalize: (): NormalizedOpportunity => {
    throw new Error('未实现');
  },
  parseExternalId: (url: string): string | null => DETAIL_URL_PATTERN.exec(url)?.[1] ?? null,
};
