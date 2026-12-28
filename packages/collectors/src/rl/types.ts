import type { RlItemState, RlSite } from '@os/shared';

// 10-rl-monitor.md「实现方案」：站点适配器与读取引擎的类型。
// 现有 SourceAdapter 面向订单详情（要求 parseDetail / normalize）；通知、资格变化、
// 仅列表可见的题目单独定义监测接口。适配器只负责 HTML → 数据与已核对的导航信息，
// 导航、限速、安全检测由 browser/ 与读取引擎负责。

export interface RlProjectDraft {
  readonly id: string | null;
  readonly title: string;
  /** 站内详情地址；没有或未核实为 null（入库前再过站内白名单） */
  readonly url: string | null;
  readonly state: RlItemState | null;
  readonly rawState: string | null;
  readonly deadline: string | null;
  readonly direction?: string | null;
  readonly requirement?: string | null;
  readonly quota?: string | null;
  readonly reward?: string | null;
}

export interface RlNoticeDraft {
  readonly id: string | null;
  readonly title: string;
  readonly url: string | null;
  readonly summary?: string | null;
  readonly publishedAt?: string | null;
  readonly unread?: boolean | null;
}

export type RlItemDraft = RlProjectDraft | RlNoticeDraft;

/** 一页列表的解析结果。empty 必须来自页面上明确的空态文案；骨架屏等一律是 unknown */
export type RlPageParse =
  | {
      readonly kind: 'items';
      readonly items: readonly RlItemDraft[];
      readonly nextPage: string | null;
    }
  | { readonly kind: 'empty' }
  | { readonly kind: 'unknown'; readonly detail: string };

export type RlListParser = (html: string, pageUrl: string) => RlPageParse;

/** 一个栏目列表的入口与解析。为 null 表示入口或选择器尚未经过现场核对（待验），不得采集 */
export interface RlListSpec {
  readonly url: string;
  readonly parse: RlListParser;
}

export interface RlSiteAdapter {
  readonly site: RlSite;
  /** 允许导航的主机（含端口）。登录跳转目标若在其他域名，只放行登录页本身 */
  readonly allowedHosts: readonly string[];
  /** 命中即判定为未登录（browser/guards 的 SESSION_EXPIRED） */
  readonly loginUrlPattern: RegExp;
  /**
   * 地址不变的单页应用（如焱云首页即登录表单）：登录页的 HTML 证据。
   * 页面加载并稳定后命中即判定为未登录。
   */
  readonly loginHtmlPattern?: RegExp;
  readonly challengeSelectors: readonly string[];
  /** 已核对的入口：未登录时会被带到登录页，用于判断登录状态 */
  readonly entryUrl: string;
  /** 显示账号稳定身份标识的页面与读取函数；任一为 null 表示账号识别点待验 */
  readonly identity: {
    readonly url: string;
    readonly read: (html: string) => string | null;
  } | null;
  readonly projects: RlListSpec | null;
  readonly notices: RlListSpec | null;
  /**
   * 列表不依赖登录态即可读取（公开数据）时为 true：跳过账号身份核对，以匿名方式读取。
   * 此时 identity 仍为 null（没有账号可核对）。
   */
  readonly publicReads?: boolean;
}
