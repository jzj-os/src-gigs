import { formatMoney, formatRate } from '../../utils/format';
import { CATEGORY_LABELS } from '../../utils/labels';
import { DataTable } from '../../components/DataTable';
import { formatDeviation } from '../opportunities/detail/analysis-display';
import type { AnalyticsCategoryRowDTO } from '../../api/analytics';

// 08-web.md §3.8：按分类分组的收益统计表格（04-scoring.md §8 的分类汇总口径）
const COLUMNS = [
  {
    key: 'category',
    header: '分类',
    render: (row: AnalyticsCategoryRowDTO) => categoryLabel(row.category),
  },
  {
    key: 'analyzed',
    header: '已分析',
    render: (row: AnalyticsCategoryRowDTO) => String(row.analyzedCount),
  },
  {
    key: 'accepted',
    header: '接单',
    render: (row: AnalyticsCategoryRowDTO) => String(row.acceptedCount),
  },
  {
    key: 'conversion',
    header: '转化率',
    render: (row: AnalyticsCategoryRowDTO) => formatRate(row.conversionRate),
  },
  {
    key: 'contract',
    header: '成交总额',
    render: (row: AnalyticsCategoryRowDTO) => formatMoney(row.totalContractCents),
  },
  {
    key: 'hours',
    header: '实际总工时',
    render: (row: AnalyticsCategoryRowDTO) =>
      row.totalActualHours === null ? '—' : `${row.totalActualHours} 小时`,
  },
  {
    key: 'hourly',
    header: '平均实际时薪',
    render: (row: AnalyticsCategoryRowDTO) => formatMoney(row.avgActualHourlyCents),
  },
  {
    key: 'deviation',
    header: '平均工时偏差',
    render: (row: AnalyticsCategoryRowDTO) => formatDeviation(row.avgHoursDeviation),
  },
] as const;

function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS] ?? category;
}

export function CategoryTable({
  rows,
}: {
  rows: readonly AnalyticsCategoryRowDTO[];
}): React.JSX.Element {
  return <DataTable columns={COLUMNS} rows={rows} rowKey={(row) => row.category} />;
}
