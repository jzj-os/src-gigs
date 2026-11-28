import { Link } from 'react-router';

import { useDashboard } from '../../api/dashboard';
import { useSettings } from '../../api/settings';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/EmptyState';
import { LlmCostBar } from './LlmCostBar';
import { MetricCards } from './MetricCards';
import { SourceStatusCard } from './SourceStatusCard';
import { TopOpportunities } from './TopOpportunities';

// 08-web.md §3.1：Dashboard。数据每 60 秒自动刷新（api/dashboard.ts）
export function DashboardPage(): React.JSX.Element {
  const dashboard = useDashboard();
  const settings = useSettings();

  if (dashboard.isPending) {
    return (
      <div className="space-y-4">
        <SkeletonRows rows={2} />
        <SkeletonRows rows={6} />
      </div>
    );
  }
  if (dashboard.isError) {
    return (
      <ErrorState message={dashboard.error.message} onRetry={() => void dashboard.refetch()} />
    );
  }
  const data = dashboard.data;
  if (data === undefined) {
    return <EmptyState hint="暂无数据" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Dashboard</h1>
        <Link
          to="/opportunities/new"
          className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700"
        >
          手动录入
        </Link>
      </div>
      <MetricCards counts={data.counts} preference={settings.data?.preference} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TopOpportunities items={data.top} />
        <SourceStatusCard sources={data.sources} />
      </div>
      <LlmCostBar costUsd={data.llmCostTodayUsd} budgetUsd={data.llmBudgetUsd} />
    </div>
  );
}
