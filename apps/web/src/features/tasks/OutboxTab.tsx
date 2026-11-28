import { useState } from 'react';
import { Link } from 'react-router';

import { useOutboxEvents, useRetryOutboxEvent } from '../../api/tasks';
import { ApiError } from '../../api/client';
import { DataTable } from '../../components/DataTable';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/EmptyState';
import { formatAbsoluteTime } from '../../utils/time';
import { OUTBOX_STATUS_LABELS, outboxEventLabel, outboxStatusLabel } from '../../utils/labels';
import { StatusFilter, TabPager } from './StatusFilter';

const PAGE_SIZE = 20;

const STATUS_OPTIONS = Object.entries(OUTBOX_STATUS_LABELS).map(([value, label]) => ({
  value,
  label,
}));

// 08-web.md §3.6：通知 Tab——事件类型、关联商机、状态、尝试次数、
// 下次重试时间、错误；dead 状态可点"重试"
export function OutboxTab(): React.JSX.Element {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [retryError, setRetryError] = useState<string | null>(null);
  const query = useOutboxEvents({ status: status === '' ? undefined : status, page });
  const retry = useRetryOutboxEvent();

  if (query.isPending) return <SkeletonRows rows={8} />;
  if (query.isError) {
    return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  }
  const { items, total } = query.data ?? { items: [], total: 0 };
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function handleRetry(id: string): void {
    setRetryError(null);
    retry.mutate(id, {
      onError: (err) => setRetryError(err instanceof ApiError ? err.message : '重试失败'),
    });
  }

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
      {retryError !== null && <p className="text-sm text-red-600">{retryError}</p>}
      <DataTable
        columns={[
          { key: 'event', header: '事件类型', render: (e) => outboxEventLabel(e.eventType) },
          {
            key: 'opportunity',
            header: '关联商机',
            render: (e) =>
              e.opportunityId !== null && e.opportunityTitle !== null ? (
                <Link
                  to={`/opportunities/${e.opportunityId}`}
                  className="text-blue-700 hover:underline"
                >
                  {e.opportunityTitle}
                </Link>
              ) : (
                '—'
              ),
          },
          { key: 'status', header: '状态', render: (e) => outboxStatusLabel(e.status) },
          { key: 'attempts', header: '尝试', render: (e) => e.attempts },
          {
            key: 'nextRetry',
            header: '下次重试',
            render: (e) => formatAbsoluteTime(e.nextRetryAt),
          },
          {
            key: 'error',
            header: '错误',
            className: 'max-w-40 truncate',
            render: (e) => e.lastError ?? '—',
          },
          {
            key: 'actions',
            header: '',
            render: (e) =>
              e.status === 'dead' ? (
                <button
                  type="button"
                  onClick={() => handleRetry(e.id)}
                  disabled={retry.isPending}
                  className="rounded border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-50"
                >
                  重试
                </button>
              ) : null,
          },
        ]}
        rows={items}
        rowKey={(e) => e.id}
      />
      {items.length === 0 && <EmptyState hint="还没有通知事件。" />}
      <TabPager page={page} pageCount={pageCount} onPage={setPage} />
    </div>
  );
}
