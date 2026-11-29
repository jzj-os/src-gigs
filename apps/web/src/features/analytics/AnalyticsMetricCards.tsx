import { formatMoney, formatRate } from '../../utils/format';
import type { AnalyticsMetrics } from '../../api/analytics';

// 08-web.md §3.8：收益统计指标卡（已分析数、接单数、转化率、成交总额、实际总工时、平均实际时薪）
export function AnalyticsMetricCards({ totals }: { totals: AnalyticsMetrics }): React.JSX.Element {
  const cards: { label: string; value: string }[] = [
    { label: '已分析数', value: String(totals.analyzedCount) },
    { label: '接单数', value: String(totals.acceptedCount) },
    { label: '转化率', value: formatRate(totals.conversionRate) },
    { label: '成交总额', value: formatMoney(totals.totalContractCents) },
    {
      label: '实际总工时',
      value: totals.totalActualHours === null ? '—' : `${totals.totalActualHours} 小时`,
    },
    { label: '平均实际时薪', value: formatMoney(totals.avgActualHourlyCents) },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {cards.map((card) => (
        <div key={card.label} className="rounded-lg border border-neutral-200 bg-white p-4">
          <div className="text-xs text-neutral-500">{card.label}</div>
          <div className="mt-1 text-2xl font-semibold">{card.value}</div>
        </div>
      ))}
    </div>
  );
}
