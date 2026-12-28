import type { RlSiteAdapter } from './types';

// 10-rl-monitor.md：是否被挡在登录页。两种证据任一命中即算未登录：
//   - 地址命中适配器的 loginUrlPattern（服务端 302 或前端路由跳到登录页）；
//   - 页面内容命中 loginHtmlPattern（单页应用地址不变，登录表单直接渲染在首页）。
// 采集流程与登录流程共用这一处判定，避免两边口径不一致。

/** 没有地址证据的站点用它：永不匹配 */
export const NO_LOGIN_URL_EVIDENCE = /$^/;

export function isLoginPage(
  adapter: Pick<RlSiteAdapter, 'loginUrlPattern' | 'loginHtmlPattern'>,
  page: { readonly url: string; readonly html: string },
): boolean {
  if (adapter.loginUrlPattern.test(page.url)) return true;
  return adapter.loginHtmlPattern?.test(page.html) ?? false;
}
