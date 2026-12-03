import type { NormalizedOpportunity } from '@os/shared';

import type { CollectPage } from './browser/collect-page';
import type { SafeContext } from './browser/safe-context';

// 06-collector.md §3：Adapter 接口，原样定义。
// Adapter 只负责 HTML → 数据（纯函数）；导航、限速、错误处理由通用采集流程负责。

export type RawListItem = {
  externalId: string;
  url: string;
  title: string;
  budgetText?: string;
  publishedText?: string;
  tags?: string[];
  statusText?: string;
};

export type RawDetail = {
  externalId: string;
  url: string;
  title: string;
  /** 需求描述 */
  descriptionText: string;
  /** 详情主体全部文本 */
  contentText: string;
  budgetText?: string;
  durationText?: string;
  deadlineText?: string;
  publishedText?: string;
  tags?: string[];
  statusText?: string;
  /** 平台显示已结束、已关闭或已选标 */
  sourceClosed: boolean;
};

export interface SourceAdapter {
  readonly sourceCode: string;
  readonly allowedHosts: readonly string[];
  readonly loginUrl: string;
  readonly loginUrlPattern: RegExp;
  readonly challengeSelectors: readonly string[];
  /** 只有登录后才能正常访问的页面 */
  readonly sessionCheckUrl: string;

  /** 以下都是纯函数：输入 HTML，不访问网络 */
  isLoggedIn(html: string): boolean;
  parseList(html: string, pageUrl: string): RawListItem[];
  parseDetail(html: string, pageUrl: string): RawDetail;
  normalize(list: RawListItem | null, detail: RawDetail, now: Date): NormalizedOpportunity;
  /** 非本平台订单 URL 返回 null */
  parseExternalId(url: string): string | null;
  /**
   * 设计扩展（增量采集）：解析列表页的下一页 URL；没有下一页返回 null。
   * 不实现此方法的 Adapter 只采集配置的 listUrls 单页。
   */
  parseNextPageUrl?(html: string, pageUrl: string): string | null;
  /**
   * 设计扩展（boss_zhipin，2026-12-03）：页面只响应受信任事件（合成
   * el.click() 被忽略），且交互元素是开关式的（兼职期望 tab 是 toggle），
   * 受信任事件 + 合成兜底会把开关切回。声明后 clickInPage 只派发
   * CDP Input 域受信任事件，不派发合成点击。未声明保留合成兜底
   * （headless/CI 模拟站点下 Input 域不触发页面处理器）。
   */
  readonly trustedClicks?: boolean;
  /**
   * 设计扩展（boss_zhipin，2026-12-03）：客户端延迟渲染的页面，
   * fetchHtml 在 load 事件后等待该选择器出现再返回内容；未声明不等待。
   */
  readonly readySelector?: string;
  /**
   * 设计扩展（boss_zhipin，2026-12-03）：列表页滚动加载（无翻页 URL）。
   * fetchHtml 返回内容前反复滚动到底部，直到页面高度连续稳定。
   */
  readonly scrollForFullList?: boolean;
  /**
   * 设计扩展（boss_zhipin，2026-12-03）：列表加载后、滚动前执行的自定义
   * 交互（点击"兼职"期望 tab——它只存在于客户端状态，无 URL，且泛"兼职"
   * 关键词搜索命中的是店员/客服类兼职，不是用户求职期望匹配的 AI/软件类
   * 兼职）。未声明不执行任何交互。
   */
  afterListReady?(page: CollectPage): Promise<void>;
  /**
   * 设计扩展（boss_zhipin，2026-12-03）：详情数据无法通过直接导航 URL
   * 获取（URL 会被平台弹回列表），由 Adapter 在当前页面交互采集
   * （点击卡片 → 等待面板 → 读取页面全局状态），返回交给 parseDetail
   * 的原始内容（HTML 或 JSON 字符串）。实现后通用流程不再对详情
   * URL 做 fetchHtml。
   */
  collectDetail?(ctx: SafeContext, item: RawListItem): Promise<string>;
  /**
   * 设计扩展（boss_zhipin，2026-12-03）：把来源配置的关键词转成搜索列表
   * 入口（如 zhipin 的 ?query=…），采集时与 config.listUrls 合并。未实现
   * 的 Adapter 忽略 config.searchKeywords。
   */
  buildSearchUrls?(keywords: readonly string[]): string[];
}
