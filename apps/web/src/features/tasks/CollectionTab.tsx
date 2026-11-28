import { useState } from 'react';

import { useCollectionTasks } from '../../api/tasks';
import { DataTable } from '../../components/DataTable';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/EmptyState';
import { formatAbsoluteTime, formatDurationMs } from '../../utils/time';
import { TASK_STATUS_LABELS, taskStatusLabel, triggerLabel } from '../../utils/labels';
import { StatusFilter, TabPager } from './StatusFilter';

const PAGE_SIZE = 20;

const STATUS_OPTIONS = Object.entries(TASK_STATUS_LABELS).map(([value, label]) => ({
  value,
  label,
}));

// 08-web.md §3.6：采集 Tab——来源、触发方式、状态、各项计数、开始时间、耗时、错误
export function CollectionTab(): React.JSX.Element {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = useCollectionTasks({ status: status === '' ? undefined : status, page });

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
          { key: 'source', header: '来源', render: (t) => t.sourceName },
          { key: 'trigger', header: '触发', render: (t) => triggerLabel(t.trigger) },
          { key: 'status', header: '状态', render: (t) => taskStatusLabel(t.status) },
          {
            key: 'counts',
            header: '找到/新增/更新/跳过/失败',
            render: (t) =>
              `${t.itemsFound} / ${t.itemsCreated} / ${t.itemsUpdated} / ${t.itemsSkipped} / ${t.detailFailed}`,
          },
          { key: 'started', header: '开始时间', render: (t) => formatAbsoluteTime(t.startedAt) },
          {
            key: 'duration',
            header: '耗时',
            render: (t) => formatDurationMs(durationOf(t.startedAt, t.finishedAt)),
          },
          {
            key: 'error',
            header: '错误',
            className: 'max-w-40 truncate',
            render: (t) => t.errorMessage ?? t.errorCode ?? '—',
          },
        ]}
        rows={items}
        rowKey={(t) => t.id}
      />
      {items.length === 0 && <EmptyState hint="还没有采集任务。去来源管理页点击“立即采集”。" />}
      <TabPager page={page} pageCount={pageCount} onPage={setPage} />
    </div>
  );
}

function durationOf(startedAt: string, finishedAt: string | null): number | null {
  if (finishedAt === null) return null;
  return new Date(finishedAt).getTime() - new Date(startedAt).getTime();
}
