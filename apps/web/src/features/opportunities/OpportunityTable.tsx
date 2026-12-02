import { Link } from 'react-router';
import { STATUS_TRANSITIONS } from '@os/shared';
import type { OpportunityStatus } from '@os/shared';

import type { OpportunityListItemDTO } from '../../api/opportunities';
import { DataTable, type Column } from '../../components/DataTable';
import { ScoreBadge } from '../../components/ScoreBadge';
import { BudgetText, Money } from '../../components/Money';
import { RelativeTime } from '../../components/RelativeTime';
import { CATEGORY_LABELS, STATUS_LABELS, sourceLabel } from '../../utils/labels';
import { formatAbsoluteTime } from '../../utils/time';
import { aiModeOf, workPeriodOfTags } from '../../utils/opportunity-display';

export interface TableActions {
  onAnalyze: (id: string) => void;
  onStatusClick: (item: OpportunityListItemDTO, to: OpportunityStatus) => void;
  analyzePendingId: string | null;
}

export function OpportunityTable({
  items,
  actions,
}: {
  items: readonly OpportunityListItemDTO[];
  actions: TableActions;
}): React.JSX.Element {
  const columns: Column<OpportunityListItemDTO>[] = [
    {
      key: 'score',
      header: '分数',
      render: (item) => <ScoreBadge item={item} />,
    },
    {
      key: 'title',
      header: '标题',
      className: 'min-w-[16rem]',
      render: (item) => (
        <div className="max-w-md">
          <Link to={`/opportunities/${item.id}`} className="font-medium hover:text-blue-600">
            {item.title}
          </Link>
          <div className="text-xs text-neutral-500">
            {sourceLabel(item.sourceCode)} · <RelativeTime date={item.publishedAt} />
            {item.contentChanged && (
              <span className="ml-1 rounded bg-orange-100 px-1 text-orange-700">已更新</span>
            )}
          </div>
          {item.prefilterReason !== null && (
            <div className="mt-0.5 inline-block rounded bg-red-50 px-1 py-0.5 text-xs text-red-600">
              已排除：{item.prefilterReason}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'publishedAt',
      header: '发布时间',
      render: (item) => (
        <span className="text-xs text-neutral-500">
          {item.publishedAt !== null
            ? formatAbsoluteTime(item.publishedAt)
            : (workPeriodOfTags(item.tags) ?? '—')}
        </span>
      ),
    },
    {
      key: 'category',
      header: '分类',
      render: (item) => (item.category === null ? '—' : CATEGORY_LABELS[item.category]),
    },
    {
      key: 'budget',
      header: '预算',
      render: (item) => (
        <BudgetText
          minCents={item.budgetMinCents}
          maxCents={item.budgetMaxCents}
          budgetText={item.budgetText}
        />
      ),
    },
    {
      key: 'hourly',
      header: '预估时薪',
      render: (item) => <Money cents={item.latestHourlyCents} />,
    },
    {
      key: 'aiScore',
      header: 'AI 机会分',
      render: (item) => {
        const mode = aiModeOf(item.category ?? 'unknown');
        if (mode === null || item.latestScore === null)
          return <span className="text-neutral-300">—</span>;
        const high = item.latestScore >= 60;
        return (
          <span className="inline-flex items-center gap-1">
            <span
              className={`rounded px-1 py-0.5 text-xs font-medium ${high ? 'bg-green-100 text-green-700' : 'bg-neutral-100 text-neutral-600'}`}
            >
              {item.latestScore} 分
            </span>
            {mode !== null && (
              <span className="rounded bg-indigo-50 px-1 py-0.5 text-xs text-indigo-600">
                {mode}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: 'deadline',
      header: '截止时间',
      render: (item) => <RelativeTime date={item.deadlineAt} />,
    },
    {
      key: 'status',
      header: '业务状态',
      render: (item) =>
        item.status === 'rejected' ? (
          <span className="inline-flex items-center gap-1">
            <span className="rounded bg-neutral-200 px-1 py-0.5 text-xs text-neutral-600">
              自动淘汰
            </span>
            {STATUS_LABELS[item.status]}
          </span>
        ) : (
          STATUS_LABELS[item.status]
        ),
    },
    {
      key: 'actions',
      header: '操作',
      render: (item) => (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => actions.onAnalyze(item.id)}
            disabled={actions.analyzePendingId === item.id}
            className="rounded border border-blue-300 px-2 py-0.5 text-xs text-blue-600 hover:bg-blue-50 disabled:opacity-50"
          >
            {actions.analyzePendingId === item.id ? '入队中…' : '分析'}
          </button>
          <details className="relative">
            <summary className="cursor-pointer list-none rounded border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-50">
              状态 ▾
            </summary>
            <div className="absolute right-0 z-10 mt-1 w-28 rounded border border-neutral-200 bg-white p-1 shadow">
              {(STATUS_TRANSITIONS[item.status] ?? []).map((to) => (
                <button
                  key={to}
                  type="button"
                  onClick={() => actions.onStatusClick(item, to)}
                  className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-neutral-100"
                >
                  {STATUS_LABELS[to]}
                </button>
              ))}
            </div>
          </details>
        </div>
      ),
    },
  ];
  return (
    <DataTable
      columns={columns}
      rows={items}
      rowKey={(row) => row.id}
      rowClassName={(row) => (row.status === 'rejected' ? 'bg-neutral-50 text-neutral-400' : '')}
    />
  );
}
