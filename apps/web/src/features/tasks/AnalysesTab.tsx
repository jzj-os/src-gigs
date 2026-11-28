import { useState } from 'react';
import { Link } from 'react-router';

import { useAnalyses } from '../../api/tasks';
import { DataTable } from '../../components/DataTable';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/EmptyState';
import { formatAbsoluteTime, formatDurationMs } from '../../utils/time';
import { ANALYSIS_RUN_STATUS_LABELS, analysisRunStatusLabel } from '../../utils/labels';
import { StatusFilter, TabPager } from './StatusFilter';

const PAGE_SIZE = 20;

const STATUS_OPTIONS = Object.entries(ANALYSIS_RUN_STATUS_LABELS).map(([value, label]) => ({
  value,
  label,
}));

// 08-web.md §3.6：分析 Tab——商机标题（链接）、类型、状态、尝试次数、耗时、成本、错误
export function AnalysesTab(): React.JSX.Element {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = useAnalyses({ status: status === '' ? undefined : status, page });

  if (query.isPending) return <SkeletonRows rows={8} />;
  if (query.isError) {
    return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  }
  const { items, total } = query.data ?? { items: [], total: 0 };
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-2">
      <StatusFilter
        value={status}
        options={STATUS_OPTIONS}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
      />
      <DataTable
        columns={[
          {
            key: 'opportunity',
            header: '商机',
            render: (a) => (
              <Link
                to={`/opportunities/${a.opportunityId}`}
                className="text-blue-700 hover:underline"
              >
                {a.opportunityTitle}
              </Link>
            ),
          },
          { key: 'type', header: '类型', render: (a) => analysisTypeLabel(a.type) },
          { key: 'status', header: '状态', render: (a) => analysisRunStatusLabel(a.status) },
          { key: 'attempts', header: '尝试', render: (a) => a.attempts },
          {
            key: 'duration',
            header: '耗时',
            render: (a) => formatDurationMs(a.durationMs),
          },
          { key: 'cost', header: '成本', render: (a) => formatCostUsd(a.costUsd) },
          {
            key: 'error',
            header: '错误',
            className: 'max-w-40 truncate',
            render: (a) => a.errorMessage ?? a.errorCode ?? '—',
          },
          { key: 'created', header: '时间', render: (a) => formatAbsoluteTime(a.createdAt) },
        ]}
        rows={items}
        rowKey={(a) => a.id}
      />
      {items.length === 0 && <EmptyState hint="还没有分析记录。" />}
      <TabPager page={page} pageCount={pageCount} onPage={setPage} />
    </div>
  );
}

function analysisTypeLabel(type: string): string {
  const LABELS: Record<string, string> = {
    classification: '分类',
    project: '开发项目',
    automation: '自动化',
  };
  return LABELS[type] ?? type;
}

function formatCostUsd(costUsd: number | null): string {
  return costUsd === null ? '—' : `$${costUsd.toFixed(4)}`;
}
