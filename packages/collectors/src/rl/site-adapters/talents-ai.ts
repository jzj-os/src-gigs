import type { RlSiteAdapter } from '../types';

import { textOf } from './identity-text';
import { parseTalentsProjects } from './talents-ai-parser';

// TalentsAI（www.talents-ai.com，Vue 单页应用）。
//
// 2026-12-27 用全新临时配置、未登录现场核对得到的事实：
//   - 站点公开代码引用的专家区入口：/expert/dashboard
//   - 未登录访问 /expert/dashboard：页面加载后由前端路由跳到 /login?redirect=/expert/dashboard，
//     标题「登录/注册 - TalentsAI 专家数据平台」，提供微信 / 手机号两种登录
//   - 会话接口 /api/v1/common/session/current 未登录返回 401
// 2026-12-28 登录后现场核对（只读勘测，未点击任何按钮）得到的事实：
//   - 登录后入口停在工作台；页头有导航「工作台 / 我的钱包 / 项目大厅 / 邀请奖励 / 课程中心」
//     与用户名（账号识别点）
//   - 项目大厅 /expert/project-square：article.project-card 卡片（结构见 talents-ai-parser.ts）
//   - 消息中心是页头按钮点开才加载的抽屉（没有独立地址）；不点击就读不到，保持待验
// DOM 里没有稳定的用户 ID：账号识别点只能取页头显示的用户名（库里只存本地摘要）。

const HOST = 'www.talents-ai.com';
const ENTRY_URL = `https://${HOST}/expert/dashboard`;
const PROJECT_SQUARE_URL = `https://${HOST}/expert/project-square`;
const USER_NAME_SELECTOR = '.expert-header .user-name';

export function createTalentsAiAdapter(): RlSiteAdapter {
  return {
    site: 'talents_ai',
    allowedHosts: [HOST],
    // 锚定协议与域名：仿冒域名（如 evil-talents-ai.com/login）不算登录页，仍是未知跳转
    loginUrlPattern: /^https:\/\/([a-z0-9-]+\.)*talents-ai\.com\/login(?:[/?#]|$)/,
    challengeSelectors: [],
    entryUrl: ENTRY_URL,
    // 身份页就是入口页：采集时复用已加载的工作台页面，不重复导航
    identity: { url: ENTRY_URL, read: (html) => textOf(html, USER_NAME_SELECTOR) },
    projects: { url: PROJECT_SQUARE_URL, parse: parseTalentsProjects },
    // 消息入口是点击才打开的抽屉，未经本人同意不点：保持待验
    notices: null,
  };
}
