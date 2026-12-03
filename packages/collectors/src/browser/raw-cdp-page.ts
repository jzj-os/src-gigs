import { AppError } from '@os/core';

import { BROWSER_NOT_RUNNING } from '../codes';
import { SOURCE_UNAVAILABLE } from './guards';
import type { CollectPage, CollectPageHandle, CollectPageResponse } from './collect-page';

export interface RawCdpBrowser {
  newPage(): Promise<CollectPage>;
  close(): Promise<void>;
}

// CDP 消息超时：正常调用毫秒级返回，兜底挂死的连接
const CDP_CALL_TIMEOUT_MS = 30_000;
// 轮询间隔：readyState / 选择器 / 元素等待
const PAGE_POLL_INTERVAL_MS = 200;

type JsonRpcResponse = { id: number; result?: unknown; error?: { message: string } };
type JsonRpcEvent = { method: string; params?: Record<string, unknown>; sessionId?: string };

interface WsSocket {
  send(data: string): void;
  close(): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'error', listener: () => void): void;
}

// 浏览器级 ws 连接：所有 target 会话按 sessionId 多路复用
class CdpConnection {
  private nextId = 1;
  private readonly pending = new Map<number, (value: unknown) => void>();
  private readonly ws: WsSocket;
  private readonly opened: Promise<void>;

  constructor(endpoint: string) {
    this.ws = new WebSocket(endpoint) as unknown as WsSocket;
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')));
    });
    this.ws.addEventListener('message', (event: MessageEvent) => {
      const msg = JSON.parse(String(event.data)) as JsonRpcResponse & JsonRpcEvent;
      if (typeof msg.id === 'number') {
        this.pending.get(msg.id)?.(msg.result);
        this.pending.delete(msg.id);
      }
      if (typeof msg.method === 'string') {
        for (const listener of this.eventListeners) {
          listener(msg.method, msg.params ?? {}, msg.sessionId);
        }
      }
    });
  }

  private readonly eventListeners = new Set<
    (method: string, params: Record<string, unknown>, sessionId?: string) => void
  >();

  /** 订阅 CDP 事件（所有会话），返回取消订阅函数 */
  onEvent(
    listener: (method: string, params: Record<string, unknown>, sessionId?: string) => void,
  ): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  async call(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<unknown> {
    await this.opened;
    const id = this.nextId++;
    const reply = new Promise<unknown>((resolve) => this.pending.set(id, resolve));
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`CDP 调用超时：${method}`)), CDP_CALL_TIMEOUT_MS),
    );
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    const result = await Promise.race([reply, timeout]);
    if (
      result !== null &&
      typeof result === 'object' &&
      'error' in (result as Record<string, unknown>)
    ) {
      throw new Error(`CDP 调用失败：${method}: ${JSON.stringify(result)}`);
    }
    return result;
  }

  close(): void {
    this.ws.close();
  }
}

interface EvaluateOk {
  result: { value?: unknown };
}

function evalValue(result: unknown): unknown {
  const value = (result as EvaluateOk | undefined)?.result?.value;
  return value;
}

function serializeFunction(fn: (...args: never[]) => unknown): string {
  return `(${fn.toString()})`;
}

function serializeArg(arg: unknown): string {
  return JSON.stringify(JSON.stringify(arg));
}

class RawCdpPage implements CollectPage {
  private currentUrl = 'about:blank';

  constructor(
    private readonly connection: CdpConnection,
    private readonly targetId: string,
    private readonly sessionId: string,
  ) {}

  async goto(
    url: string,
    options: { waitUntil: 'load'; timeout: number },
  ): Promise<CollectPageResponse | null> {
    // 等待本会话的 load 事件：采集流程会对同一 URL 连续导航（会话检查
    // 与列表抓取），不能用"URL 是否变化"判断加载完成
    const loadFired = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error('页面加载超时'));
      }, options.timeout);
      const off = this.connection.onEvent((method, _params, sessionId) => {
        if (method === 'Page.loadEventFired' && sessionId === this.sessionId) {
          clearTimeout(timer);
          off();
          resolve();
        }
      });
    });
    try {
      await this.connection.call('Page.navigate', { url }, this.sessionId);
      await loadFired;
    } catch (error) {
      throw new AppError(
        SOURCE_UNAVAILABLE,
        `页面加载失败：${error instanceof Error ? error.message : String(error)}`,
        { retryable: true },
      );
    }
    this.currentUrl = url;
    // load 之后客户端脚本仍会继续改 DOM（SPA 渲染），稍作缓冲
    await this.waitForTimeout(PAGE_POLL_INTERVAL_MS * 3);
    return null;
  }

  url(): string {
    return this.currentUrl;
  }

  async content(): Promise<string> {
    return this.evalString('document.documentElement.outerHTML');
  }

  async $(selector: string): Promise<Record<string, unknown> | null> {
    const found = await this.evalBoolean(
      `document.querySelector(${JSON.stringify(selector)}) !== null`,
    );
    return found ? { selector } : null;
  }

  async evaluate<T>(fn: () => T): Promise<T> {
    return this.evalJson<T>(`${serializeFunction(fn as () => unknown)}()`);
  }

  async waitForSelector(
    selector: string,
    options?: { state?: 'visible' | 'attached'; timeout?: number },
  ): Promise<unknown> {
    const timeout = options?.timeout ?? 10_000;
    const expression = `document.querySelector(${JSON.stringify(selector)}) !== null`;
    await this.pollUntilTrue(expression, timeout);
    return { selector };
  }

  async click(
    selector: string,
    options?: { timeout?: number; trustedOnly?: boolean },
  ): Promise<void> {
    const timeout = options?.timeout ?? 15_000;
    const trustedOnly = options?.trustedOnly === true;
    // 用 Input 域派发受信任的鼠标事件（el.click() 合成事件 isTrusted=false，
    // boss_zhipin 的"兼职"期望 tab 等页面只响应受信任事件）。视口小于元素
    // 中心时 Input 事件落不到元素上，先滚动到视口内再取坐标。
    // trustedOnly（boss_zhipin）：不派发合成点击。开关式元素（兼职 tab 是
    // toggle）被 Input 事件打开后又被合成事件切回，等待开关状态的流程全部
    // 超时；且真实平台只响应受信任事件，合成事件对它无效。接受合成事件的
    // 页面（CI 模拟站点，headless 下 Input 不触发处理器）保持合成兜底。
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const rect = (await this.connection.call(
        'Runtime.evaluate',
        {
          expression: `(function () {
            var el = document.querySelector(${JSON.stringify(selector)});
            if (el === null) return null;
            el.scrollIntoView({ block: 'center' });
            var r = el.getBoundingClientRect();
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
          })()`,
          returnByValue: true,
        },
        this.sessionId,
      )) as { result?: { value?: { x: number; y: number } | null } };
      const point = rect.result?.value;
      if (point !== null && point !== undefined) {
        const press = {
          type: 'mousePressed',
          x: point.x,
          y: point.y,
          button: 'left',
          buttons: 1,
          clickCount: 1,
          pointerType: 'mouse',
        };
        const release = {
          type: 'mouseReleased',
          x: point.x,
          y: point.y,
          button: 'left',
          buttons: 0,
          clickCount: 1,
          pointerType: 'mouse',
        };
        await this.connection.call(
          'Input.dispatchMouseEvent',
          { ...press, type: 'mouseMoved' },
          this.sessionId,
        );
        await this.connection.call('Input.dispatchMouseEvent', press, this.sessionId);
        await this.connection.call('Input.dispatchMouseEvent', release, this.sessionId);
        // trustedOnly（boss_zhipin）：不派发合成点击。一次 click() 必须只对应
        // 一次页面事件——开关式元素（兼职期望 tab 是 toggle）被 Input 事件
        // 打开后又被合成事件切回，等待开关状态的流程全部超时；且真实平台
        // 只响应受信任事件，合成事件对它无效。接受合成事件的页面（CI 模拟
        // 站点，headless 下 Input 不触发处理器）保留合成兜底。
        if (!trustedOnly) {
          await this.connection.call(
            'Runtime.evaluate',
            {
              expression: `(function () {
                var el = document.querySelector(${JSON.stringify(selector)});
                if (el === null) return false;
                el.click();
                return true;
              })()`,
              returnByValue: true,
            },
            this.sessionId,
          );
        }
        return;
      }
      await this.waitForTimeout(PAGE_POLL_INTERVAL_MS);
    }
    throw new AppError(SOURCE_UNAVAILABLE, `页面元素未找到：${selector}`, { retryable: true });
  }

  async waitForFunction<T, A>(
    fn: (arg: A) => T | null,
    arg: A,
    options: { polling: number; timeout: number },
  ): Promise<CollectPageHandle<T>> {
    const deadline = Date.now() + options.timeout;
    // arg 为 undefined 时直接调用（JSON.parse(JSON.stringify(undefined))
    // 是非法表达式，页面内每次轮询都会抛 SyntaxError 导致永远超时）；
    // 有值时经 JSON 往返传参（与 Playwright 的序列化语义一致）
    const invocation =
      arg === undefined
        ? `${serializeFunction(fn as (a: never) => unknown)}()`
        : `${serializeFunction(fn as (a: never) => unknown)}(JSON.parse(${serializeArg(arg)}))`;
    while (Date.now() < deadline) {
      const result = (await this.connection.call(
        'Runtime.evaluate',
        { expression: invocation, returnByValue: true },
        this.sessionId,
      )) as unknown;
      const value = evalValue(result);
      if (value !== null && value !== undefined) {
        return { jsonValue: async () => value as T };
      }
      await this.waitForTimeout(options.polling);
    }
    throw new AppError('SOURCE_UNAVAILABLE', '等待页面状态超时', { retryable: true });
  }

  async waitForTimeout(ms: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  async close(): Promise<void> {
    await this.connection.call('Target.closeTarget', { targetId: this.targetId });
  }

  /** 轮询表达式直到返回 true（页面内只读判定，超时抛可重试错误） */
  private async pollUntilTrue(expression: string, timeout: number): Promise<void> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await this.evalBoolean(expression)) {
        return;
      }
      await this.waitForTimeout(PAGE_POLL_INTERVAL_MS);
    }
    throw new AppError('SOURCE_UNAVAILABLE', '等待页面元素超时', { retryable: true });
  }

  private async evalJson<T>(expression: string): Promise<T> {
    const result = (await this.connection.call(
      'Runtime.evaluate',
      { expression, returnByValue: true },
      this.sessionId,
    )) as unknown;
    return evalValue(result) as T;
  }

  private async evalString(expression: string): Promise<string> {
    return (await this.evalJson<string>(expression)) ?? '';
  }

  private async evalBoolean(expression: string): Promise<boolean> {
    return (await this.evalJson<boolean>(expression)) === true;
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new AppError(
      BROWSER_NOT_RUNNING,
      '调试浏览器未运行，请先手动启动该来源的调试浏览器后重试',
      {
        retryable: true,
      },
    );
  }
  return (await response.json()) as T;
}

// 设计扩展（boss_zhipin，2026-12-03）：CDP 搭车模式的裸 CDP 浏览器。
// 只启用 Page 域、绝不调用 Runtime.enable（zhipin 客户端 JS 检测到
// Runtime.enable 会把页面跳到 about:blank）；close 只断开连接并关闭
// 自己创建的 target，不关外部浏览器进程。
export function createRawCdpBrowser(endpoint: string): RawCdpBrowser {
  const targets: string[] = [];
  let connection: CdpConnection | null = null;

  const getEndpoint = async (): Promise<CdpConnection> => {
    if (connection !== null) return connection;
    let version: { webSocketDebuggerUrl?: string };
    try {
      version = await fetchJson<{ webSocketDebuggerUrl?: string }>(`${endpoint}/json/version`);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        BROWSER_NOT_RUNNING,
        '调试浏览器未运行，请先手动启动该来源的调试浏览器后重试',
        {
          retryable: true,
        },
      );
    }
    if (version.webSocketDebuggerUrl === undefined) {
      throw new AppError(BROWSER_NOT_RUNNING, '调试浏览器未开放调试端口', { retryable: true });
    }
    connection = new CdpConnection(version.webSocketDebuggerUrl);
    return connection;
  };

  return {
    async newPage(): Promise<CollectPage> {
      const cdp = await getEndpoint();
      let created: { id: string };
      try {
        created = await fetchJson<{ id: string }>(
          `${endpoint}/json/new?${encodeURIComponent('about:blank')}`,
          { method: 'PUT' },
        );
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(
          BROWSER_NOT_RUNNING,
          '调试浏览器未运行，请先手动启动该来源的调试浏览器后重试',
          {
            retryable: true,
          },
        );
      }
      targets.push(created.id);
      const attached = (await cdp.call('Target.attachToTarget', {
        targetId: created.id,
        flatten: true,
      })) as { sessionId: string };
      // 事件（Page.loadEventFired）需要 Page 域；刻意不启用 Runtime 域
      await cdp.call('Page.enable', {}, attached.sessionId);
      return new RawCdpPage(cdp, created.id, attached.sessionId);
    },

    async close(): Promise<void> {
      if (connection === null) return;
      for (const targetId of targets) {
        try {
          await connection.call('Target.closeTarget', { targetId });
        } catch {
          // target 可能已被外部关闭；不影响收尾
        }
      }
      connection.close();
      connection = null;
    },
  };
}

export type { CollectPage, CollectPageHandle };
