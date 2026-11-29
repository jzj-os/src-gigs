import { useState } from 'react';

import { TIME_RANGE_OPTIONS } from '@os/shared';

import { useAnalytics } from '../../api/analytics';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/EmptyState';
import { AnalyticsMetricCards } from './AnalyticsMetricCards';
import { CategoryTable } from './CategoryTable';

// 08-web.md §3.8：收益统计页。时间范围选择 + 指标卡 + 按分类分组表格。
export function AnalyticsPage(): React.JSX.Element {
  const [timeRange, setTimeRange] = useState<number>(90);
  const analytics = useAnalytics(timeRange);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">收益统计</h1>
        <label className="flex items-center gap-1.5 text-sm">
          <span className="text-neutral-500">时间范围</span>
          <select
            value={timeRange}
            onChange={(e) => setTimeRange(Number(e.target.value))}
            className="rounded border border-neutral-300 px-2 py-1"
          >
            {TIME_RANGE_OPTIONS.map((days) => (
              <option key={days} value={days}>
                近 {days} 天
              </option>
            ))}
          </select>
        </label>
      </div>

      {analytics.isPending ? (
        <SkeletonRows rows={2} />
      ) : analytics.isError ? (
        <ErrorState message={analytics.error.message} onRetry={() => void analytics.refetch()} />
      ) : analytics.data === undefined ? (
        <EmptyState hint="暂无数据" />
      ) : (
        <>
          <AnalyticsMetricCards totals={analytics.data.totals} />
          <CategoryTable rows={analytics.data.byCategory} />
        </>
      )}
    </div>
  );
}
