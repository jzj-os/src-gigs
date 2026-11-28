import type { Db } from '@os/core';
import { AppError, clearSourcePause } from '@os/core';
import { ADAPTER_NOT_FOUND, getAdapter, type BrowserManager } from '@os/collectors';

// 06-collector.md §7：source:login。
// headed 打开 loginUrl，用户在浏览器完成登录后回终端按回车，
// 程序检查登录状态；成功则清除暂停并标记 logged_in。
export interface SourceLoginDeps {
  readonly db: Db;
  readonly manager: BrowserManager;
}

export type LoginOutcome = 'logged_in' | 'logged_out';

export interface SourceLoginOptions {
  readonly headed?: boolean;
  /** 等待用户在终端按回车；CLI 传入 readline 实现，测试传 no-op */
  readonly waitForConfirm?: () => Promise<void>;
}

export async function runSourceLogin(
  deps: SourceLoginDeps,
  sourceCode: string,
  options: SourceLoginOptions = {},
): Promise<LoginOutcome> {
  const adapter = getAdapter(sourceCode);
  if (adapter === null) {
    throw new AppError(ADAPTER_NOT_FOUND, `来源没有可用的采集适配器：${sourceCode}`);
  }
  const waitForConfirm = options.waitForConfirm ?? (async () => undefined);
  const loggedIn = await deps.manager.withContext(
    sourceCode,
    { headed: options.headed ?? true },
    async (ctx) => {
      // 登录页本身匹配 loginUrlPattern 且常含验证元素，跳过安全检测
      await ctx.fetchHtml(adapter.loginUrl, { skipGuards: true });
      await waitForConfirm();
      const session = await ctx.fetchHtml(adapter.sessionCheckUrl);
      return adapter.isLoggedIn(session.html);
    },
  );
  if (loggedIn) {
    await clearSourcePause(deps.db, sourceCode);
  }
  return loggedIn ? 'logged_in' : 'logged_out';
}
