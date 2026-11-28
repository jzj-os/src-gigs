import { Link } from 'react-router';

import type { DashboardCountsDTO } from '../../api/dashboard';
import type { Preference } from '@os/shared';

// 08-web.md §3.1：第一行 6 个指标卡，点击跳转到带对应筛选的列表。
// 设计未覆盖"今日新增"的列表筛选条件，采用按发布时间倒序（sort=published）。
export function MetricCards({
  counts,
  preference,
}: {
  counts: DashboardCountsDTO;
  preference: Preference | undefined;
}): React.JSX.Element {
  const qualifiedThreshold = preference?.qualifiedThreshold ?? 75;
  const cards: { label: string; value: number; to: string }[] = [
    { label: '今日新增', value: counts.todayNew, to: '/opportunities?sort=published' },
    {
      label: '待分析',
      value: counts.pendingAnalysis,
      to: '/opportunities?analysisStatus=queued&analysisStatus=running',
    },
    {
      label: '需人工复核',
      value: counts.needsReview,
      to: '/opportunities?analysisStatus=needs_review',
    },
    {
      label: '高分待处理',
      value: counts.qualified,
      to: `/opportunities?scoreMin=${qualifiedThreshold}`,
    },
    { label: '重点跟进', value: counts.following, to: '/opportunities?status=following' },
    { label: '即将截止', value: counts.expiringSoon, to: '/opportunities?sort=deadline' },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {cards.map((card) => (
        <Link
          key={card.label}
          to={card.to}
          className="rounded-lg border border-neutral-200 bg-white p-4 hover:border-blue-400"
        >
          <div className="text-xs text-neutral-500">{card.label}</div>
          <div className="mt-1 text-2xl font-semibold">{card.value}</div>
        </Link>
      ))}
    </div>
  );
}
