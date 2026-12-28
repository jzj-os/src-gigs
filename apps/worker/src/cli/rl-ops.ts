import { AppError, identityDigest, RlMonitorPayloadSchema, type Db } from '@os/core';

import type { createLogger } from '@os/core';

import {
  isLoginPage,
  type RlBrowserManager,
  type RlSiteAdapter,
  type SafeContext,
} from '@os/collectors';
import { RL_SITE_BROWSERS, RL_SITE_LABELS, RL_SITES, isRlSite } from '@os/shared';

import { createRlMonitorHandler } from '../handlers/rl-monitor';
import { describeAccount, listRlAccounts } from './rl-accounts';

// 10-rl-monitor.md「每轮流程和人工登录」在 CLI 上的落地：
// - 手动检查：前台跑一轮（trigger=cli），打印各账号栏目的状态；
// - 调度开关：按站点开关 rl_accounts.schedule_enabled（默认关闭）；
// - 登录：headed 打开该账号专属的浏览器配置，停在入口页（未登录时即登录页）等本人完成登录，
//   回终端确认后判定登录状态：已登录则解除登录暂停，并把页面上的稳定身份标识摘要绑定为该账号。
// 程序不读取、不打印 Cookie、密码或验证码——都只在浏览器窗口里由本人输入。

const DEFAULT_ACCOUNT = 'main';
const LOGIN_PAUSE_REASON = 'login_required';
const SESSION_EXPIRED = 'SESSION_EXPIRED';

export interface RlOpsDeps {
  readonly db: Db;
  readonly log: ReturnType<typeof createLogger>;
  readonly browser: RlBrowserManager;
  readonly getAdapter: (site: string) => RlSiteAdapter | null;
  readonly now: () => Date;
  /** 等用户在终端确认（CLI 传入 readline；测试传 no-op） */
  readonly waitForConfirm?: () => Promise<void>;
}

function assertKnownSite(site: string): void {
  if (!isRlSite(site)) {
    throw new AppError('VALIDATION_ERROR', `未知的平台代码，可选：${RL_SITES.join('、')}`);
  }
}

function requireAdapter(deps: RlOpsDeps, site: string): RlSiteAdapter {
  assertKnownSite(site);
  const adapter = deps.getAdapter(site);
  if (adapter === null) {
    throw new AppError(
      'VALIDATION_ERROR',
      `${RL_SITE_LABELS[site as keyof typeof RL_SITE_LABELS]} 的站点适配器待现场核对，暂不支持该操作`,
    );
  }
  return adapter;
}

// 参数在边界过一遍队列的 payload schema：站点、账号别名不合法直接拒绝
function toPayload(args: { readonly site?: string | undefined; readonly account?: string | undefined }) {
  const payload = RlMonitorPayloadSchema.safeParse({ trigger: 'cli', site: args.site, account: args.account });
  if (!payload.success) {
    const paths = payload.error.issues.map((issue) => issue.path.map(String).join('.'));
    throw new AppError('VALIDATION_ERROR', `参数不合法：${[...new Set(paths)].join(', ')}`);
  }
  return payload.data;
}

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** 立即检查（手动检查，或登录后只重查该站），返回每个账号各栏目的状态行 */
export async function runRlCheckNow(
  deps: RlOpsDeps & { readonly snapshotPath: string },
  args: { readonly site?: string | undefined; readonly account?: string | undefined },
): Promise<readonly string[]> {
  if (args.site !== undefined) assertKnownSite(args.site);
  const handler = createRlMonitorHandler({
    db: deps.db,
    log: deps.log,
    browser: deps.browser,
    now: deps.now,
    sleep: realSleep,
    snapshotPath: deps.snapshotPath,
    getAdapter: deps.getAdapter,
  });
  await handler(toPayload(args));
  const rows = await listRlAccounts(deps.db, {
    site: args.site,
    account: args.account,
  });
  return rows.flatMap(describeAccount);
}

/** 按站点开关调度；返回给用户看的一句话 */
export async function setRlSchedule(db: Db, site: string, enabled: boolean): Promise<string> {
  assertKnownSite(site);
  const result = await db.rlAccount.updateMany({ where: { site }, data: { scheduleEnabled: enabled } });
  const label = RL_SITE_LABELS[site as keyof typeof RL_SITE_LABELS];
  return `已${enabled ? '开启' : '关闭'} ${label}（${site}）的调度，涉及 ${result.count} 个账号`;
}

export interface RlLoginResult {
  readonly outcome: 'logged_in' | 'logged_out';
  readonly bound: boolean;
  readonly lines: readonly string[];
}

interface AfterConfirm {
  readonly loggedIn: boolean;
  /** 登录后页面上读到的稳定身份标识；未配置识别点或未登录为 null */
  readonly marker: string | null;
}

export interface RlLoginOptions {
  /** 给定时不等终端回车，而是等页面自己离开登录页（最多 timeoutMs） */
  readonly waitForLogin?: { readonly timeoutMs: number; readonly pollMs?: number };
}

export async function runRlLogin(
  deps: RlOpsDeps,
  site: string,
  account: string = DEFAULT_ACCOUNT,
  options: RlLoginOptions = {},
): Promise<RlLoginResult> {
  const adapter = requireAdapter(deps, site);
  const waitForConfirm = deps.waitForConfirm ?? (async () => undefined);
  const label = `${RL_SITE_LABELS[adapter.site]}（${adapter.site}）/${account}`;
  const seen = await deps.browser.withAccount(
    adapter,
    account,
    { headed: true, browser: RL_SITE_BROWSERS[adapter.site] },
    async (ctx) => {
      await openEntry(ctx, adapter);
      if (options.waitForLogin === undefined) {
        await waitForConfirm();
      } else {
        // 只等页面地址离开登录页：不刷新、不导航，本人正在这个页面上登录
        await ctx.waitForLoginToClear(
          { urlPattern: adapter.loginUrlPattern, htmlPattern: adapter.loginHtmlPattern },
          options.waitForLogin,
        );
      }
      return readAfterConfirm(ctx, adapter);
    },
  );
  if (!seen.loggedIn) {
    return {
      outcome: 'logged_out',
      bound: false,
      lines: [`${label} 仍是未登录状态：请在浏览器窗口里完成登录后重试（pnpm cli rl:login ${site} ${account}）`],
    };
  }
  return finishLogin(deps, adapter, account, label, seen.marker);
}

// 入口页：未登录时会被带到登录页，fetchHtml 抛 SESSION_EXPIRED——这正是要停下等本人登录的页面。
// 其余错误（挑战页、网络等）不是「未登录」，原样抛出。
async function openEntry(ctx: SafeContext, adapter: RlSiteAdapter): Promise<void> {
  try {
    await ctx.fetchHtml(adapter.entryUrl);
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== SESSION_EXPIRED) throw error;
  }
}

// 登录后读页面身份标识。单页应用的页头用户名、问候语都是在页面加载之后才由前端脚本渲染的，
// 所以一律等页面稳定下来再读，不在 load 那一刻取。
async function readAfterConfirm(ctx: SafeContext, adapter: RlSiteAdapter): Promise<AfterConfirm> {
  const settled = await ctx.awaitSettled();
  if (isLoginPage(adapter, settled)) return { loggedIn: false, marker: null };
  if (adapter.identity === null) return { loggedIn: true, marker: null };
  // 身份页就是入口页时复用当前页面；否则导航过去并同样等稳定
  const page =
    adapter.identity.url === adapter.entryUrl ? settled : await loadSettled(ctx, adapter.identity.url);
  return { loggedIn: true, marker: adapter.identity.read(page.html) };
}

async function loadSettled(
  ctx: SafeContext,
  url: string,
): Promise<{ url: string; html: string }> {
  await ctx.fetchHtml(url);
  return ctx.awaitSettled();
}

async function finishLogin(
  deps: RlOpsDeps,
  adapter: RlSiteAdapter,
  account: string,
  label: string,
  marker: string | null,
): Promise<RlLoginResult> {
  const cleared = await deps.db.rlAccount.updateMany({
    where: { site: adapter.site, account, pausedReason: LOGIN_PAUSE_REASON },
    data: { pausedReason: null },
  });
  const lines = [`${label} 已登录${cleared.count > 0 ? '，登录暂停已解除' : ''}`];
  if (adapter.identity === null) {
    return {
      outcome: 'logged_in',
      bound: false,
      lines: [...lines, '账号识别点待现场核对：暂未绑定身份，采集时会如实报告 identity_unknown'],
    };
  }
  if (marker === null || marker === '') {
    return {
      outcome: 'logged_in',
      bound: false,
      lines: [...lines, '页面读不到账号身份标识：未绑定，未采集'],
    };
  }
  await deps.db.rlAccount.updateMany({
    where: { site: adapter.site, account },
    data: { identityDigest: identityDigest(marker), identityBoundAt: deps.now() },
  });
  return { outcome: 'logged_in', bound: true, lines: [...lines, '已绑定账号身份（只保存摘要）'] };
}

