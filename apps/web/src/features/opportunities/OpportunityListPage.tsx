import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { useDashboard } from '../../api/dashboard';
import { useAnalyzeOpportunity, useFunnelStats, useOpportunities } from '../../api/opportunities';
import { ErrorState, EmptyState, SkeletonRows } from '../../components/EmptyState';
import { StatusChangeDialog } from '../../components/StatusChangeDialog';
import type { OpportunityListItemDTO } from '../../api/opportunities';
import { filtersToSearchParams, parseFilters, toApiQuery } from './list-filters';
import type { OpportunityFilters } from './list-filters';
import { activeTabKey, findTab, OPPORTUNITY_TABS } from './opportunity-tabs';
import { AiTopFive } from './AiTopFive';
import { FilterBar, PAGE_SIZES } from './FilterBar';
import { OpportunityTable } from './OpportunityTable';
import type { OpportunityStatus } from '@os/shared';

const SEARCH_DEBOUNCE_MS = 400;

export function OpportunityListPage(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = parseFilters(searchParams);
  const opportunities = useOpportunities(toApiQuery(filters));
  const rejectedView = useOpportunities({ status: ['rejected'], page: 1, pageSize: 1 });
  const rejectedCount = rejectedView.data?.total ?? 0;
  const analyze = useAnalyzeOpportunity();
  const dashboard = useDashboard();
  // 单一来源 tab 激活时显示漏斗：原始抓到 → AI 筛完保留 / 淘汰
  // （必须在所有 early return 之前调用——React hooks 顺序要求）
  const funnelSource = filters.source.length === 1 ? (filters.source[0] ?? null) : null;
  const funnel = useFunnelStats(funnelSource);
  const [statusTarget, setStatusTarget] = useState<{
    item: OpportunityListItemDTO;
    to: OpportunityStatus;
  } | null>(null);
  const [searchDraft, setSearchDraft] = useState(filters.q);

  // 浏览器导航（前进/后退）改变 URL 时，草稿跟随 URL，避免防抖把旧草稿写回
  useEffect(() => {
    setSearchDraft(filters.q);
  }, [filters.q]);

  // 搜索框 400ms 防抖后同步到 URL
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchDraft !== filters.q) {
        applyFilters({ ...filters, q: searchDraft, page: 1 });
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });

  function applyFilters(next: OpportunityFilters): void {
    setSearchParams(filtersToSearchParams(next), { replace: false });
  }

  if (opportunities.isPending) return <SkeletonRows rows={8} />;
  if (opportunities.isError) {
    return (
      <ErrorState
        message={opportunities.error.message}
        onRetry={() => void opportunities.refetch()}
      />
    );
  }
  const { items, total } = opportunities.data ?? { items: [], total: 0 };
  const pageCount = Math.max(1, Math.ceil(total / filters.pageSize));
  const activeKey = activeTabKey(filters.source);
  const activeTab = activeKey === null ? null : findTab(activeKey);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">商机列表</h1>
        <Link
          to="/opportunities/new"
          className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700"
        >
          手动录入
        </Link>
      </div>
      <AiTopFive />
      {funnelSource !== null && funnel.data !== undefined && (
        <div className="rounded border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-700">
          <b>{activeTab?.label ?? funnelSource}</b>　原始抓到 <b>{funnel.data.total}</b> 条， AI
          筛完剩 <b className="text-green-700">{funnel.data.kept}</b> 条 （淘汰{' '}
          <b className="text-red-600">{funnel.data.rejected}</b> 条）
        </div>
      )}
      {rejectedCount > 0 && !filters.status.includes('rejected') && (
        <div className="flex items-center justify-between rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span>
            已自动淘汰 <b>{rejectedCount}</b> 条：非软件需求（主播/带货/培训类）、预算低于目标时薪
            等——淘汰理由见每条红字与详情决策记录
          </span>
          <button
            type="button"
            onClick={() => applyFilters({ ...filters, status: ['rejected'], page: 1 })}
            className="shrink-0 rounded border border-amber-400 px-2 py-0.5 text-xs hover:bg-amber-100"
          >
            查看已淘汰
          </button>
        </div>
      )}
      <div className="flex items-center gap-1 border-b border-neutral-200">
        {OPPORTUNITY_TABS.map((tab) => {
          const active = activeKey === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => applyFilters({ ...filters, source: tab.sources, page: 1 })}
              className={`rounded-t border-b-2 px-3 py-1.5 text-sm ${
                active
                  ? 'border-blue-600 font-medium text-blue-600'
                  : 'border-transparent text-neutral-500 hover:text-neutral-700'
              }`}
            >
              {tab.label}
              {tab.pending && <span className="ml-1 text-xs text-neutral-400">（待接入）</span>}
            </button>
          );
        })}
      </div>
      <input
        type="search"
        value={searchDraft}
        placeholder="搜索标题或描述"
        onChange={(e) => setSearchDraft(e.target.value)}
        className="w-full max-w-md rounded border border-neutral-300 px-3 py-1.5 text-sm"
      />
      <FilterBar
        filters={filters}
        onChange={applyFilters}
        sources={(dashboard.data?.sources ?? []).map((source) => source.code)}
      />
      <OpportunityTable
        items={items}
        actions={{
          onAnalyze: (id) => analyze.mutate({ id }),
          onStatusClick: (item, to) => setStatusTarget({ item, to }),
          analyzePendingId: analyze.isPending ? (analyze.variables?.id ?? null) : null,
        }}
      />
      {statusTarget !== null && (
        <StatusChangeDialog
          id={statusTarget.item.id}
          from={statusTarget.item.status}
          to={statusTarget.to}
          onClose={() => setStatusTarget(null)}
        />
      )}
      <div className="flex items-center justify-between text-sm">
        <span className="text-neutral-500">共 {total} 条</span>
        <div className="flex items-center gap-2">
          <select
            value={filters.pageSize}
            onChange={(e) =>
              applyFilters({ ...filters, pageSize: Number(e.target.value), page: 1 })
            }
            className="rounded border border-neutral-300 px-1 py-1"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size} 条/页
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={filters.page <= 1}
            onClick={() => applyFilters({ ...filters, page: filters.page - 1 })}
            className="rounded border border-neutral-300 px-2 py-1 disabled:opacity-40"
          >
            上一页
          </button>
          <span>
            {filters.page} / {pageCount}
          </span>
          <button
            type="button"
            disabled={filters.page >= pageCount}
            onClick={() => applyFilters({ ...filters, page: filters.page + 1 })}
            className="rounded border border-neutral-300 px-2 py-1 disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      </div>
      {items.length === 0 && (
        <EmptyState
          hint={
            activeTab?.pending === true
              ? '八戒兼职频道（jianzhi.zbj.com）采集尚未接入，接入后这里会自动出现数据。'
              : '没有符合条件的商机。去来源管理启用采集，或手动录入。'
          }
          action={
            activeTab?.pending === true ? undefined : (
              <Link
                to="/opportunities/new"
                className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700"
              >
                手动录入
              </Link>
            )
          }
        />
      )}
    </div>
  );
}
