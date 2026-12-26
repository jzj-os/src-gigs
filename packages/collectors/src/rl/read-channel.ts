import { AppError } from '@os/core';
import type { RlCheckStatus, RlCoverage } from '@os/shared';

import {
  ACCESS_RESTRICTED,
  CHALLENGE_DETECTED,
  SESSION_EXPIRED,
  SOURCE_UNAVAILABLE,
  UNEXPECTED_REDIRECT,
} from '../browser/guards';
import { PAGE_LIMIT_REACHED } from '../browser/rate-limit';
import { PAGE_STRUCTURE_CHANGED } from '../codes';
import type { SafeContext } from '../browser/safe-context';
import type { RlItemDraft, RlListParser } from './types';

// 10-rl-monitor.md「每轮流程」：分别检查通知和项目，确认列表行或明确空态后，
// 按已核对的分页控件走到末页；遇重复页、超过 20 页或超时则记为部分覆盖。
// 资格受限、未找到入口、页面改版都不能算空列表。
// 这里只读一个栏目、不重试：临时网络错误的延迟重试由上层（run-check）负责。

// 单个栏目一轮最多翻的页数；超过即视为分页不收敛
const MAX_PAGES = 20;

// browser/guards 与解析器抛出的错误码 → 栏目检查状态
const STATUS_BY_CODE: Readonly<Record<string, RlCheckStatus>> = {
  [SESSION_EXPIRED]: 'login_required',
  [CHALLENGE_DETECTED]: 'blocked',
  [ACCESS_RESTRICTED]: 'blocked',
  [UNEXPECTED_REDIRECT]: 'blocked',
  [SOURCE_UNAVAILABLE]: 'network_error',
  [PAGE_STRUCTURE_CHANGED]: 'layout_changed',
  [PAGE_LIMIT_REACHED]: 'partial',
};

const PARTIAL_COVERAGE: Readonly<Record<string, RlCoverage>> = {
  partial: 'partial',
};

export interface RlChannelRead {
  readonly status: RlCheckStatus;
  readonly coverage: RlCoverage;
  readonly pages: number;
  /** 只有 status=ok 时才有内容；失败与部分覆盖一律不带条目 */
  readonly items: readonly RlItemDraft[];
  readonly detail?: string;
}

function withoutItems(status: RlCheckStatus, pages: number, detail?: string): RlChannelRead {
  const coverage = PARTIAL_COVERAGE[status] ?? 'none';
  return detail === undefined
    ? { status, coverage, pages, items: [] }
    : { status, coverage, pages, items: [], detail };
}

function pageSignature(items: readonly RlItemDraft[]): string {
  return items
    .map((item) => item.id ?? `?${item.title}`)
    .sort()
    .join('\u0000');
}

export async function readRlList(
  ctx: SafeContext,
  firstUrl: string,
  parse: RlListParser,
): Promise<RlChannelRead> {
  const items: RlItemDraft[] = [];
  const seenPages = new Set<string>();
  let url: string | null = firstUrl;
  let pages = 0;
  while (url !== null) {
    if (pages >= MAX_PAGES) return withoutItems('partial', pages, `超过 ${MAX_PAGES} 页仍未到末页`);
    let html: string;
    let pageUrl: string;
    try {
      ({ html, url: pageUrl } = await ctx.fetchHtml(url));
    } catch (error) {
      return readFailure(error, pages);
    }
    pages += 1;
    const parsed = parse(html, pageUrl);
    if (parsed.kind === 'unknown') return withoutItems('layout_changed', pages, parsed.detail);
    if (parsed.kind === 'empty') break;
    const signature = pageSignature(parsed.items);
    if (seenPages.has(signature)) return withoutItems('partial', pages, '分页不推进：出现重复页');
    seenPages.add(signature);
    items.push(...parsed.items);
    url = parsed.nextPage;
  }
  return { status: 'ok', coverage: 'complete', pages, items };
}

// 可归类的采集错误码映射为栏目状态；其余异常不是采集层面的结果，原样抛给上层
function readFailure(error: unknown, pages: number): RlChannelRead {
  if (error instanceof AppError && error.code in STATUS_BY_CODE) {
    return withoutItems(STATUS_BY_CODE[error.code] ?? 'blocked', pages, error.message);
  }
  throw error;
}
