import type { createLogger } from '@os/core';

import type { Boss, CollectionPayload, Db, DomainCtx } from '@os/core';
import {
  AppError,
  findAllExternalIds,
  findRecentItems,
  ingestCollected,
  recordCollectionFailure,
  recordCollectionSuccess,
  touchOpportunitiesLastSeen,
} from '@os/core';
import type { RawListItem, SafeContext, SourceAdapter } from '@os/collectors';
import {
  ADAPTER_NOT_FOUND,
  PAGE_LIMIT_REACHED_CODE,
  PAUSING_ERROR_CODES,
  SESSION_EXPIRED,
  SOURCE_UNAVAILABLE,
  getAdapter,
  type BrowserManager,
} from '@os/collectors';
import { SourceConfigSchema, type SourceConfig } from '@os/shared';

import { effectiveListUrls } from './list-urls';

// 06-collector.md §4：采集流程。
// 1. 读取来源（schedule 触发时未启用或已暂停 → 结束 §4.1）
// 2. insert collection_task(running)
// 3. withContext：会话检查 → 单链接模式 / 列表 + 详情
// 4. 更新任务状态与统计（detailFailed>0 → partial）
// 5. 成功/失败处理（06 §6）
export interface CollectionHandlerDeps {
  readonly db: Db;
  readonly boss: Boss | null;
  readonly log: ReturnType<typeof createLogger>;
  readonly browserManager: BrowserManager;
  readonly now?: () => Date;
}

export type CollectionHandler = (payload: CollectionPayload) => Promise<void>;

export function createCollectionHandler(deps: CollectionHandlerDeps): CollectionHandler {
  return async (payload) => {
    const now = deps.now ?? (() => new Date());
    const source = await deps.db.source.findUnique({ where: { code: payload.sourceCode } });
    if (source === null) {
      deps.log.warn({ sourceCode: payload.sourceCode }, 'collection: 来源不存在，跳过');
      return;
    }
    if (payload.trigger === 'schedule' && (!source.enabled || source.pausedReason !== null)) {
      deps.log.info({ sourceCode: payload.sourceCode }, 'collection: 来源未启用或已暂停，跳过');
      return;
    }
    const config = SourceConfigSchema.parse(source.config);
    const task = await deps.db.collectionTask.create({
      data: { sourceId: source.id, trigger: payload.trigger, status: 'running' },
    });
    try {
      const stats = await runCollection(deps, source.code, config, payload, now);
      const status = stats.detailFailed > 0 ? ('partial' as const) : ('succeeded' as const);
      await deps.db.collectionTask.update({
        where: { id: task.id },
        data: { ...stats, status, finishedAt: now() },
      });
      await recordCollectionSuccess(deps.db, source.code, now());
    } catch (error) {
      const appError = toAppError(error);
      await deps.db.collectionTask.update({
        where: { id: task.id },
        data: {
          status: 'failed',
          errorCode: appError.code,
          errorMessage: appError.message,
          finishedAt: now(),
        },
      });
      await recordCollectionFailure(deps.db, source.code, {
        errorCode: appError.code,
        message: appError.message,
        retryable: appError.retryable,
      });
      throw error;
    }
  };
}

function toAppError(error: unknown): AppError {
  return error instanceof AppError
    ? error
    : new AppError('COLLECTION_ERROR', String(error), { retryable: false });
}

// ---------- 采集主体（06 §4.3） ----------

interface RunStats {
  itemsFound: number;
  itemsCreated: number;
  itemsUpdated: number;
  itemsSkipped: number;
  detailFailed: number;
  pagesVisited: number;
}

const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;

async function runCollection(
  deps: CollectionHandlerDeps,
  sourceCode: string,
  config: SourceConfig,
  payload: CollectionPayload,
  now: () => Date,
): Promise<RunStats> {
  const stats: RunStats = {
    itemsFound: 0,
    itemsCreated: 0,
    itemsUpdated: 0,
    itemsSkipped: 0,
    detailFailed: 0,
    pagesVisited: 0,
  };
  const adapter = getAdapterFor(sourceCode);
  const domainCtx = {
    db: deps.db,
    boss: deps.boss,
    actor: 'collector',
    now,
  };
  await deps.browserManager.withContext(
    sourceCode,
    {
      headed: config.headedCollection,
      // CDP 搭车模式（boss_zhipin）：连接用户手动启动的调试浏览器
      cdpEndpoint: config.cdpEndpoint,
      rateLimit: {
        minIntervalMs: config.minIntervalMs,
        // 增量采集：列表翻页与详情抓取分账——限速器上限为两者之和，
        // 避免长翻页链把预算烧光后详情抓取被饿死（2026-12-01）
        maxPagesPerRun: config.maxPagesPerRun + config.maxItemsPerRun,
      },
    },
    async (ctx) => {
      await checkSession(deps, adapter, ctx, stats);
      if (payload.url !== undefined) {
        await collectSingleUrl(adapter, ctx, domainCtx, sourceCode, payload.url, stats, now);
        return;
      }
      const knownIds = await findAllExternalIds(deps.db, await sourceIdOf(deps, sourceCode));
      if (adapter.collectDetail !== undefined) {
        // 交互式详情（boss_zhipin）：列表是轮换流（每次加载内容不同），
        // 详情必须在该入口 DOM 存活期间立即采集——先抓完所有列表再回头
        // 点击时，重新导航会让已发现条目从 DOM 消失（点击全部超时）
        const { itemsFound } = await collectInteractiveListAndDetails(
          adapter,
          ctx,
          config,
          stats,
          knownIds,
          deps,
          domainCtx,
          sourceCode,
          now,
        );
        stats.itemsFound = itemsFound;
      } else {
        const items = await collectListPages(adapter, ctx, config, stats, knownIds);
        stats.itemsFound = items.length;
        await collectDetails(deps, adapter, ctx, domainCtx, sourceCode, items, stats, now);
      }
    },
  );
  return stats;
}

function getAdapterFor(sourceCode: string): SourceAdapter {
  const adapter = getAdapter(sourceCode);
  if (adapter === null) {
    throw new AppError(ADAPTER_NOT_FOUND, `来源没有可用的采集适配器：${sourceCode}`);
  }
  return adapter;
}

// 06 §4.3a：会话检查。未登录抛 SESSION_EXPIRED，更新 session_status。
async function checkSession(
  deps: CollectionHandlerDeps,
  adapter: SourceAdapter,
  ctx: SafeContext,
  stats: RunStats,
): Promise<void> {
  const page = await ctx.fetchHtml(adapter.sessionCheckUrl);
  stats.pagesVisited += 1;
  const loggedIn = adapter.isLoggedIn(page.html);
  await deps.db.source.update({
    where: { code: adapter.sourceCode },
    data: { sessionStatus: loggedIn ? 'logged_in' : 'logged_out' },
  });
  if (!loggedIn) {
    throw new AppError(SESSION_EXPIRED, '登录已失效');
  }
}

// 06 §4.3b：手动录入链接模式。
async function collectSingleUrl(
  adapter: SourceAdapter,
  ctx: SafeContext,
  domainCtx: DomainCtx,
  sourceCode: string,
  url: string,
  stats: RunStats,
  now: () => Date,
): Promise<void> {
  const raw = await fetchRawDetail(adapter, ctx, stats, {
    externalId: adapter.parseExternalId(url) ?? '',
    url,
    title: '',
  });
  const detail = adapter.parseDetail(raw, url);
  const normalized = adapter.normalize(null, detail, now());
  stats.itemsFound = 1;
  const s = await ingestCollected(domainCtx, sourceCode, [normalized]);
  stats.itemsCreated += s.created;
  stats.itemsUpdated += s.updated;
  stats.itemsSkipped += s.skipped;
  stats.detailFailed += s.detailFailed;
}

// 06 §4.3c：抓取全部列表页，合并去重并截断到 maxItemsPerRun。
// 设计扩展（增量采集，2026-11-30）：Adapter 支持 parseNextPageUrl 时逐页
// 跟随翻页；连续 EARLY_STOP_KNOWN_PAGES 页全部是已入库条目时提前收工
// （后续页面大概率也是旧数据，避免每轮把全站旧页翻一遍）。
const EARLY_STOP_KNOWN_PAGES = 3;

async function collectListPages(
  adapter: SourceAdapter,
  ctx: SafeContext,
  config: SourceConfig,
  stats: RunStats,
  knownIds: ReadonlySet<string>,
): Promise<RawListItem[]> {
  const items: RawListItem[] = [];
  const budget = { listPages: 0 };
  // listUrls + 关键词搜索入口（adapter.buildSearchUrls，boss_zhipin 等）
  for (const listUrl of effectiveListUrls(adapter, config)) {
    const chainStoppedEarly = await collectListChain(
      adapter,
      ctx,
      config,
      stats,
      knownIds,
      listUrl,
      items,
      budget,
    );
    if (chainStoppedEarly) {
      continue;
    }
    // 链条因列表页数预算耗尽：不再访问后续 listUrl（预算已尽）
    if (budget.listPages >= config.maxPagesPerRun) {
      break;
    }
  }
  const unique = new Map<string, RawListItem>();
  for (const item of items) {
    if (!unique.has(item.externalId)) {
      unique.set(item.externalId, item);
    }
  }
  return [...unique.values()].slice(0, config.maxItemsPerRun);
}

// 交互式详情适配器（boss_zhipin）：逐入口"列表 → 立即点详情"。条目跨
// 入口去重（seen）；详情点击计入 maxItemsPerRun 配额，达到上限提前收工。
async function collectInteractiveListAndDetails(
  adapter: SourceAdapter,
  ctx: SafeContext,
  config: SourceConfig,
  stats: RunStats,
  knownIds: ReadonlySet<string>,
  deps: CollectionHandlerDeps,
  domainCtx: DomainCtx,
  sourceCode: string,
  now: () => Date,
): Promise<{ itemsFound: number }> {
  const seen = new Set<string>();
  let itemsFound = 0;
  let detailsAttempted = 0;
  const budget = { listPages: 0 };
  for (const listUrl of effectiveListUrls(adapter, config)) {
    const entryItems: RawListItem[] = [];
    await collectListChain(
      adapter,
      ctx,
      config,
      stats,
      knownIds,
      listUrl,
      entryItems,
      budget,
    );
    // 跨入口去重
    const fresh: RawListItem[] = [];
    for (const item of entryItems) {
      if (!seen.has(item.externalId)) {
        seen.add(item.externalId);
        fresh.push(item);
      }
    }
    itemsFound += fresh.length;
    // 该入口 DOM 存活期间立即采详情；点击被安全检查屏蔽时刷新入口页重试
    const attempted = await collectDetailsForBatch(
      deps,
      adapter,
      ctx,
      domainCtx,
      sourceCode,
      fresh,
      stats,
      now,
      async () => {
        await ctx.fetchHtml(listUrl, { scrollToBottom: false });
      },
    );
    detailsAttempted += attempted;
    if (detailsAttempted >= config.maxItemsPerRun) {
      break;
    }
  }
  return { itemsFound };
}

/** 跟随单条 listUrl 的翻页链；返回 true 表示因早停结束（预算未耗尽） */
async function collectListChain(
  adapter: SourceAdapter,
  ctx: SafeContext,
  config: SourceConfig,
  stats: RunStats,
  knownIds: ReadonlySet<string>,
  listUrl: string,
  items: RawListItem[],
  budget: { listPages: number },
): Promise<boolean> {
  let consecutiveKnownPages = 0;
  let currentUrl: string | null = listUrl;
  try {
    while (currentUrl !== null && budget.listPages < config.maxPagesPerRun) {
      const page = await ctx.fetchHtml(currentUrl);
      stats.pagesVisited += 1;
      budget.listPages += 1;
      const pageItems = adapter.parseList(page.html, page.url);
      items.push(...pageItems);
      // 空页与全已知页同样计入连续无新增（深页码常返回空列表，不应重置计数）
      const hasNew = pageItems.some((item) => !knownIds.has(item.externalId));
      consecutiveKnownPages = hasNew ? 0 : consecutiveKnownPages + 1;
      if (consecutiveKnownPages >= EARLY_STOP_KNOWN_PAGES) {
        return true;
      }
      currentUrl = adapter.parseNextPageUrl?.(page.html, page.url) ?? null;
    }
  } catch (error) {
    if (isPageLimitReached(error)) {
      return false;
    }
    throw error;
  }
  return true;
}

// 06 §4.3d：逐条抓取详情并入库。可重试的单条失败 detailFailed++ 继续；
// 不可重试错误直接中止；达到导航上限正常收尾。
// 设计扩展（2026-12-03，boss_zhipin 多入口）：交互式详情（collectDetail）
// 只能点击当前 DOM 里的卡片——按条目归属的列表页分组，换组时重新导航
// 到对应列表页（fetchHtml 重跑 tab 点击与滚动，保证卡片在 DOM 中）。
async function collectDetails(
  deps: CollectionHandlerDeps,
  adapter: SourceAdapter,
  ctx: SafeContext,
  domainCtx: DomainCtx,
  sourceCode: string,
  items: readonly RawListItem[],
  stats: RunStats,
  now: () => Date,
): Promise<void> {
  await collectDetailsForBatch(deps, adapter, ctx, domainCtx, sourceCode, items, stats, now);
}

// 逐条抓取详情并入库（一批条目共用当前页面）。已知条目（recent 24h）
// 跳过只更新 lastSeen；返回实际尝试详情点击的条数。
async function collectDetailsForBatch(
  deps: CollectionHandlerDeps,
  adapter: SourceAdapter,
  ctx: SafeContext,
  domainCtx: DomainCtx,
  sourceCode: string,
  items: readonly RawListItem[],
  stats: RunStats,
  now: () => Date,
  refreshPage?: () => Promise<void>,
): Promise<number> {
  const sourceId = await sourceIdOf(deps, sourceCode);
  const recent = await findRecentItems(
    deps.db,
    sourceId,
    items.map((item) => item.externalId),
    new Date(now().getTime() - RECENT_WINDOW_MS),
  );
  const recentIds = new Set(recent.map((row) => row.externalId));
  // 已知条目不计详情，但仍更新 lastSeen（与单条跳过同等处理）
  const recentItems = items.filter((item) => recentIds.has(item.externalId));
  if (recentItems.length > 0) {
    stats.itemsSkipped += await touchOpportunitiesLastSeen(
      deps.db,
      sourceId,
      recentItems.map((item) => item.externalId),
      now(),
    );
  }
  let attempted = 0;
  let refreshes = 0;
  for (const item of items) {
    if (recentIds.has(item.externalId)) {
      continue;
    }
    attempted += 1;
    // 点击被平台安全检查静默屏蔽（_jobInfo 等待超时）时刷新入口页重试：
    // 重新导航得到干净页面，恢复点击能力（boss_zhipin 2026-12-03 线上实测）
    let { outcome, error } = await collectOneDetail(
      deps,
      adapter,
      ctx,
      domainCtx,
      sourceCode,
      item,
      stats,
      now,
    );
    if (outcome === 'retry' && refreshPage !== undefined && refreshes < MAX_DETAIL_PAGE_REFRESHES) {
      refreshes += 1;
      deps.log.info({ sourceCode, url: item.url }, 'collection: 详情超时，刷新入口页重试');
      await refreshPage();
      ({ outcome, error } = await collectOneDetail(
        deps,
        adapter,
        ctx,
        domainCtx,
        sourceCode,
        item,
        stats,
        now,
      ));
    }
    if (outcome === 'page-limit') {
      return attempted;
    }
    if (outcome === 'fail' || outcome === 'retry') {
      stats.detailFailed += 1;
      const errorCode = error instanceof AppError ? error.code : 'UNKNOWN';
      const errorMessage = error instanceof Error ? error.message : String(error);
      deps.log.warn({ sourceCode, url: item.url, errorCode, errorMessage }, 'collection: 单条详情失败');
    }
  }
  return attempted;
}

// 详情点击失败分类：page-limit = 预算耗尽正常收尾；pause = 直接上抛；
// retry = 等待页面状态超时（刷新重试）；fail = 最终失败（计一次 detailFailed）
type DetailOutcome = 'ok' | 'page-limit' | 'pause' | 'retry' | 'fail';

// 单批刷新上限：持续被门控时不会无限刷新
const MAX_DETAIL_PAGE_REFRESHES = 3;

async function collectOneDetail(
  deps: CollectionHandlerDeps,
  adapter: SourceAdapter,
  ctx: SafeContext,
  domainCtx: DomainCtx,
  sourceCode: string,
  item: RawListItem,
  stats: RunStats,
  now: () => Date,
): Promise<{ outcome: DetailOutcome; error?: unknown }> {
  try {
    const raw = await fetchRawDetail(adapter, ctx, stats, item);
    const detail = adapter.parseDetail(raw, item.url);
    const normalized = adapter.normalize(item, detail, now());
    const s = await ingestCollected(domainCtx, sourceCode, [normalized]);
    stats.itemsCreated += s.created;
    stats.itemsUpdated += s.updated;
    stats.itemsSkipped += s.skipped;
    return { outcome: 'ok' };
  } catch (error) {
    if (isPageLimitReached(error)) {
      return { outcome: 'page-limit' };
    }
    if (isPausingError(error)) {
      throw error;
    }
    const errorCode = error instanceof AppError ? error.code : 'UNKNOWN';
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorCode === SOURCE_UNAVAILABLE && errorMessage.includes('等待页面状态超时')) {
      return { outcome: 'retry', error };
    }
    return { outcome: 'fail', error };
  }
}

// 设计扩展（boss_zhipin，2026-12-03）：Adapter 实现 collectDetail 时详情
// 走交互式采集（点击 → 等待 → 读页面状态），不再做详情导航；
// 否则保持 fetchHtml(item.url)。两种方式都计入 pagesVisited 与限速预算。
async function fetchRawDetail(
  adapter: SourceAdapter,
  ctx: SafeContext,
  stats: RunStats,
  item: RawListItem,
): Promise<string> {
  if (adapter.collectDetail !== undefined) {
    const raw = await adapter.collectDetail(ctx, item);
    stats.pagesVisited += 1;
    return raw;
  }
  const page = await ctx.fetchHtml(item.url);
  stats.pagesVisited += 1;
  return page.html;
}

function isPageLimitReached(error: unknown): boolean {
  return error instanceof AppError && error.code === PAGE_LIMIT_REACHED_CODE;
}

function isPausingError(error: unknown): boolean {
  return (
    error instanceof AppError && (PAUSING_ERROR_CODES as readonly string[]).includes(error.code)
  );
}

async function sourceIdOf(deps: CollectionHandlerDeps, sourceCode: string): Promise<string> {
  const source = await deps.db.source.findUniqueOrThrow({ where: { code: sourceCode } });
  return source.id;
}
