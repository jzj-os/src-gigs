import type { RlSiteAdapter } from '../types';

// TalentsAI（www.talents-ai.com，Nuxt 应用）。
//
// 2026-12-27 用全新临时配置、未登录现场核对得到的事实：
//   - 站点公开代码引用的专家区入口：/expert/dashboard（另有 /expert/invitations）
//   - 未登录访问 /expert/dashboard → 最终落在 /login?redirect=/expert/dashboard，
//     标题「登录/注册 - TalentsAI 专家数据平台」，提供微信 / 手机号两种登录
//   - 会话接口 /api/v1/common/session/current 未登录返回 401
// 项目大厅、通知列表、账号识别点都只在登录后可见，未登录拿不到实证——
// 按 10-rl-monitor.md「缺少实证的路径标为待验，禁止猜 URL」，以下三项保持 null，
// 采集时如实报告 layout_changed（待验），不做任何猜测性导航。
// 负责人用 `pnpm cli rl:login talents_ai` 登录后，用真实页面补齐。

const HOST = 'www.talents-ai.com';

export function createTalentsAiAdapter(): RlSiteAdapter {
  return {
    site: 'talents_ai',
    allowedHosts: [HOST],
    // 锚定协议与域名：仿冒域名（如 evil-talents-ai.com/login）不算登录页，仍是未知跳转
    loginUrlPattern: /^https:\/\/([a-z0-9-]+\.)*talents-ai\.com\/login(?:[/?#]|$)/,
    challengeSelectors: [],
    entryUrl: `https://${HOST}/expert/dashboard`,
    identity: null,
    projects: null,
    notices: null,
  };
}
