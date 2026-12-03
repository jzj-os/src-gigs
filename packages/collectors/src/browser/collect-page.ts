// SafeContext 依赖的页面能力子集。Playwright 的 Page 与裸 CDP shim
// （RawCdpPage）都实现这一接口——CDP 搭车模式不能用 Playwright：
// connectOverCDP 会启用 Runtime 域，zhipin 客户端 JS 检测到后把页面
// 跳到 about:blank（2026-12-03 真机验证），裸 CDP 只启用 Page 域则放行。
export interface CollectPageResponse {
  status(): number;
}

export interface CollectPageHandle<T> {
  jsonValue(): Promise<T>;
}

export interface CollectPage {
  goto(
    url: string,
    options: { waitUntil: 'load'; timeout: number },
  ): Promise<CollectPageResponse | null>;
  url(): string;
  content(): Promise<string>;
  /** 选择器命中返回真值对象，未命中返回 null */
  $(selector: string): Promise<unknown>;
  /** fn 在页面上下文执行：不能引用 Node 侧闭包变量 */
  evaluate<T>(fn: () => T): Promise<T>;
  waitForSelector(
    selector: string,
    options?: { state?: 'visible' | 'attached'; timeout?: number },
  ): Promise<unknown>;
  click(selector: string, options?: { timeout?: number; trustedOnly?: boolean }): Promise<void>;
  /**
   * 轮询页面状态直到 check 返回非 null（或超时抛错）。
   * check 在页面上下文执行：不能引用 Node 侧闭包变量，需要的值经 arg
   * 传入（JSON 序列化）。
   */
  waitForFunction<T, A>(
    fn: (arg: A) => T | null,
    arg: A,
    options: { polling: number; timeout: number },
  ): Promise<CollectPageHandle<T>>;
  waitForTimeout(ms: number): Promise<void>;
  close(): Promise<void>;
}
