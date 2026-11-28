import { Link } from 'react-router';

import { useDashboard } from '../api/dashboard';

// 08-web.md §2：顶部全局提示条，数据来自 /dashboard 的 alerts
export function GlobalAlertBar(): React.JSX.Element | null {
  const dashboard = useDashboard();
  const alerts = dashboard.data?.alerts;
  if (alerts === undefined) return null;

  const items: React.ReactNode[] = [];
  if (alerts.workerDown) {
    items.push(<span key="worker">Worker 未运行，采集和分析任务不会执行</span>);
  }
  if (alerts.llmBudgetExceeded) {
    items.push(<span key="budget">LLM 今日预算已用完，分析任务将失败</span>);
  }
  for (const source of alerts.pausedSources) {
    items.push(
      <span key={`paused-${source.code}`}>
        来源已暂停：
        {source.name}（{source.pausedReason}）
        <Link to="/sources" className="ml-1 underline">
          去来源管理
        </Link>
      </span>,
    );
  }
  if (items.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-x-6 gap-y-1 bg-yellow-100 px-4 py-2 text-sm text-yellow-900">
      {items.map((item, index) => (
        <span key={index} className="flex items-center gap-1">
          {item}
        </span>
      ))}
    </div>
  );
}
