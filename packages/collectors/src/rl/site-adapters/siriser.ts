import type { RlSiteAdapter } from '../types';

import { parseSiriserProjects, readSiriserIdentity } from './siriser-parser';

// 晓天睿士（www.siriser.com，阿里 SSO 登录的 React 单页应用）。
//
// 2026-12-27 用全新临时配置、未登录现场核对得到的事实：
//   - 入口 /siriser/register 未登录 302 到阿里 SSO 登录页
//     mozi-login.alibaba-inc.com/ssoLogin.htm?APP_NAME=corpus&BACK_URL=…
// 2026-12-28 登录后现场核对（只读勘测，未点击任何按钮）得到的事实：
//   - 登录后入口自动到 /siriser/workbench（工作台），问候语里有用户名（账号识别点）
//   - 菜单「工作台 / 我的项目 / 结算管理 / 项目中心 / 活动中心」都是点击触发、没有链接地址；
//     路由取自站点公开前端代码的菜单表
//   - 「项目中心」/siriser/market：该账号当前为空列表（原文见 siriser-parser.ts）。
//     平台是一对一定向邀约制：没有符合领域的项目是常态
//   - 「全部消息」是点击才打开的面板：不点击就读不到，保持待验
// DOM 里没有稳定的用户 ID：账号识别点只能取问候语里的名字（库里只存本地摘要）。

const HOST = 'www.siriser.com';
const ENTRY_URL = `https://${HOST}/siriser/register`;
const MARKET_URL = `https://${HOST}/siriser/market`;

const SSO_LOGIN_PATH_PATTERN = /^https:\/\/mozi-login\.alibaba-inc\.com\/ssoLogin\.htm/;

export function createSiriserAdapter(): RlSiteAdapter {
  return {
    site: 'siriser',
    allowedHosts: [HOST],
    // 实测 302 目标：未登录时入口被带到阿里 SSO
    loginUrlPattern: SSO_LOGIN_PATH_PATTERN,
    challengeSelectors: [],
    // 登录状态探针：未登录 → SSO；已登录 → 自动到工作台
    entryUrl: ENTRY_URL,
    // 身份页就是入口页：登录后入口自动到工作台，采集时复用，不重复导航
    identity: { url: ENTRY_URL, read: readSiriserIdentity },
    projects: { url: MARKET_URL, parse: parseSiriserProjects },
    // 消息入口是点击才打开的面板，未经本人同意不点：保持待验
    notices: null,
  };
}
