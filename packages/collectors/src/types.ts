import type { NormalizedOpportunity } from '@os/shared';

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
}
