import { verifyIdentity, type IdentityVerdict } from '@os/core';
import {
  RlBatchNoticeItemSchema,
  RlBatchProjectItemSchema,
  RlBatchSchema,
  shanghaiIso,
  type RlBatch,
  type RlBatchNoticeItem,
  type RlBatchProjectItem,
  type RlChannelName,
  type RlCheckStatus,
  type RlCoverage,
} from '@os/shared';
import { z } from 'zod';

import { AppError } from '@os/core';

import type { SafeContext } from '../browser/safe-context';
import { isLoginPage } from './login-evidence';
import { readRlList, type RlChannelRead } from './read-channel';
import type { RlItemDraft, RlListSpec, RlSiteAdapter } from './types';

// 10-rl-monitor.md「每轮流程和人工登录」：一个账号的一轮检查。
// ① 打开已核对的入口：未登录会被带到登录页（SESSION_EXPIRED）→ 两个栏目都记 login_required；
// ② 比对页面稳定身份标识的本地摘要：不符或无法确认时不采集、不覆盖历史，提示重新绑定；
// ③ 通知与项目分别读取、各自成批（允许一项成功另一项失败）；
//    临时网络错误延迟 60 秒重试一次；入口或选择器待验的栏目不采集。
// 调用方负责把批次交给 ingestRlBatch；这里不碰数据库。

export const RL_RETRY_DELAY_MS = 60_000;

const SCOPE = 'all-v1';
const CHANNEL_ORDER: readonly RlChannelName[] = ['notices', 'projects'];

const PENDING_DETAIL = '入口与选择器待现场核对，未采集';
const IDENTITY_PENDING_DETAIL = '账号识别点待现场核对，未采集';
const CLIENT_LOGIN_REDIRECT_DETAIL =
  '入口被带到登录页：请运行 pnpm cli rl:login <site> 在浏览器里完成登录';
const UNBOUND_DETAIL = '尚未绑定账号身份：请运行 pnpm cli rl:login <site> 完成登录并绑定';
const MISMATCH_DETAIL = '页面身份与已绑定的不一致（可能切换了账号）：未采集，请重新绑定';
const IDENTITY_UNREADABLE_DETAIL = '页面读不到账号身份标识：未采集';
const INVALID_ITEMS_DETAIL = '条目字段不符合契约：未采集';

// browser/guards 的错误码 → 栏目状态
const STATUS_BY_CODE: Readonly<Record<string, RlCheckStatus>> = {
  SESSION_EXPIRED: 'login_required',
  CHALLENGE_DETECTED: 'blocked',
  ACCESS_RESTRICTED: 'blocked',
  UNEXPECTED_REDIRECT: 'blocked',
  SOURCE_UNAVAILABLE: 'network_error',
};

export interface RlCheckDeps {
  readonly adapter: RlSiteAdapter;
  readonly account: string;
  readonly runId: string;
  readonly now: () => Date;
  /** 已绑定的身份摘要（rl_accounts.identity_digest）；null = 尚未绑定 */
  readonly boundIdentity: string | null;
  readonly sleep: (ms: number) => Promise<void>;
  readonly retryDelayMs?: number;
  /** 解析为未知时等待列表渲染的上限（毫秒）；默认 10 秒，测试可调短 */
  readonly settleMaxMs?: number;
}

export interface RlAccountCheck {
  /** anonymous：公开读取的站点，未做账号身份核对 */
  readonly identity: IdentityVerdict | 'anonymous';
  /** 顺序固定：先通知后项目 */
  readonly channels: readonly RlBatch[];
}

interface ReadOutcome {
  readonly status: RlCheckStatus;
  readonly coverage: RlCoverage;
  readonly pages: number;
  readonly items: readonly RlItemDraft[];
  readonly detail?: string;
}

export async function runRlCheck(ctx: SafeContext, deps: RlCheckDeps): Promise<RlAccountCheck> {
  const checkedAt = deps.now();
  try {
    await ctx.fetchHtml(deps.adapter.entryUrl);
    // 前端路由守卫做的客户端跳转（会话接口返回 401 后才跳登录页）发生在 load 事件之后：
    // 等跳转结束后再看最终地址，否则会把「正要跳登录页」误判成已登录
    const settled = await ctx.awaitSettled();
    if (isLoginPage(deps.adapter, settled)) {
      return {
        identity: 'unknown',
        channels: failedChannels(deps, checkedAt, 'login_required', CLIENT_LOGIN_REDIRECT_DETAIL),
      };
    }
    // 公开读取的站点没有账号可核对；其余站点先比对页面身份摘要
    if (deps.adapter.publicReads !== true) {
      const identity = await verifyAccount(ctx, deps, settled.html);
      if (identity.verdict !== 'match') {
        return {
          identity: identity.verdict,
          channels: failedChannels(deps, checkedAt, 'identity_unknown', identity.detail),
        };
      }
    }
  } catch (error) {
    return { identity: 'unknown', channels: failedByError(error, deps, checkedAt) };
  }
  const channels: RlBatch[] = [];
  for (const channel of CHANNEL_ORDER) {
    channels.push(await readChannelBatch(ctx, deps, channel, checkedAt));
  }
  return { identity: deps.adapter.publicReads === true ? 'anonymous' : 'match', channels };
}

async function verifyAccount(
  ctx: SafeContext,
  deps: RlCheckDeps,
  entryHtml: string,
): Promise<{ verdict: IdentityVerdict; detail: string }> {
  const { identity } = deps.adapter;
  if (identity === null) return { verdict: 'unknown', detail: IDENTITY_PENDING_DETAIL };
  if (deps.boundIdentity === null) return { verdict: 'unbound', detail: UNBOUND_DETAIL };
  // 身份页就是入口页时复用已加载并稳定下来的页面，不重复导航（省一次限速等待）
  const html =
    identity.url === deps.adapter.entryUrl
      ? entryHtml
      : (await ctx.fetchHtml(identity.url)).html;
  const marker = identity.read(html);
  if (marker === null || marker === '')
    return { verdict: 'unknown', detail: IDENTITY_UNREADABLE_DETAIL };
  return verifyIdentity(deps.boundIdentity, marker) === 'match'
    ? { verdict: 'match', detail: '' }
    : { verdict: 'mismatch', detail: MISMATCH_DETAIL };
}

// 入口或身份页上的采集错误：两个栏目记同一个状态。无法归类（非采集错误码）的原样抛出
function failedByError(error: unknown, deps: RlCheckDeps, checkedAt: Date): readonly RlBatch[] {
  if (!(error instanceof AppError) || !(error.code in STATUS_BY_CODE)) throw error;
  return failedChannels(deps, checkedAt, STATUS_BY_CODE[error.code] ?? 'blocked', error.message);
}

function failedChannels(
  deps: RlCheckDeps,
  checkedAt: Date,
  status: RlCheckStatus,
  detail: string,
): readonly RlBatch[] {
  const outcome: ReadOutcome = { status, coverage: 'none', pages: 0, items: [], detail };
  return CHANNEL_ORDER.map((channel) => toBatch(deps, channel, checkedAt, outcome));
}

async function readChannelBatch(
  ctx: SafeContext,
  deps: RlCheckDeps,
  channel: RlChannelName,
  checkedAt: Date,
): Promise<RlBatch> {
  const spec = deps.adapter[channel];
  const pending: ReadOutcome = {
    status: 'layout_changed',
    coverage: 'none',
    pages: 0,
    items: [],
    detail: PENDING_DETAIL,
  };
  if (spec === null) return toBatch(deps, channel, checkedAt, pending);
  const read = await readWithRetry(ctx, spec, deps);
  const items = validItems(channel, read.items);
  if (items === null) {
    return toBatch(deps, channel, checkedAt, {
      ...read,
      status: 'layout_changed',
      coverage: 'none',
      items: [],
      detail: INVALID_ITEMS_DETAIL,
    });
  }
  return toBatch(deps, channel, checkedAt, { ...read, items });
}

// 只对临时网络错误重试一次；其余结果（含部分覆盖、未登录、被拦）直接返回
async function readWithRetry(
  ctx: SafeContext,
  spec: RlListSpec,
  deps: RlCheckDeps,
): Promise<RlChannelRead> {
  const readOptions = { settleMaxMs: deps.settleMaxMs };
  const first = await readRlList(ctx, spec.url, spec.parse, readOptions);
  if (first.status !== 'network_error') return first;
  await deps.sleep(deps.retryDelayMs ?? RL_RETRY_DELAY_MS);
  return readRlList(ctx, spec.url, spec.parse, readOptions);
}

// 外部输入（HTML 解析结果）先过 Zod；不合约的条目整批拒收，不做局部修补
function validItems(channel: RlChannelName, items: readonly RlItemDraft[]): RlItemDraft[] | null {
  const schema: z.ZodType<readonly RlItemDraft[]> =
    channel === 'projects'
      ? z.array(RlBatchProjectItemSchema as z.ZodType<RlBatchProjectItem>)
      : z.array(RlBatchNoticeItemSchema as z.ZodType<RlBatchNoticeItem>);
  const parsed = schema.safeParse(items);
  return parsed.success ? [...parsed.data] : null;
}

function toBatch(
  deps: RlCheckDeps,
  channel: RlChannelName,
  checkedAt: Date,
  outcome: ReadOutcome,
): RlBatch {
  const base = {
    runId: deps.runId,
    site: deps.adapter.site,
    account: deps.account,
    channel,
    scope: SCOPE,
    checkedAt: shanghaiIso(checkedAt),
    status: outcome.status,
    coverage: outcome.coverage,
    pages: outcome.pages,
  };
  return RlBatchSchema.parse(
    outcome.detail === undefined
      ? { ...base, items: outcome.items }
      : { ...base, items: outcome.items, detail: outcome.detail },
  );
}
