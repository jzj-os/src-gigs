import { DataTable, type Column } from '../../../components/DataTable';
import type { AnalysisSummaryDTO } from '../../../api/opportunities';
import { formatAbsoluteTime } from '../../../utils/time';

const TYPE_LABELS: Record<string, string> = {
  classification: '分类',
  project: '项目分析',
  automation: '自动化分析',
};

const STATUS_LABELS: Record<string, string> = {
  succeeded: '成功',
  failed: '失败',
  running: '运行中',
  pending: '等待中',
};

// 08-web.md §3.3 左栏 9：分析记录表（每次 LLM 调用的时间、类型、模型、
// skill 版本、耗时、成本、状态、错误）
export function AnalysesTableSection({
  analyses,
}: {
  analyses: readonly AnalysisSummaryDTO[];
}): React.JSX.Element {
  if (analyses.length === 0) return <p className="text-neutral-500">暂无分析记录。</p>;
  const columns: Column<AnalysisSummaryDTO>[] = [
    { key: 'createdAt', header: '时间', render: (row) => formatAbsoluteTime(row.createdAt) },
    { key: 'type', header: '类型', render: (row) => TYPE_LABELS[row.type] ?? row.type },
    { key: 'modelId', header: '模型', render: (row) => row.modelId },
    { key: 'skillVersion', header: 'skill 版本', render: (row) => row.skillVersion },
    {
      key: 'duration',
      header: '耗时',
      render: (row) => (row.durationMs === null ? '—' : `${(row.durationMs / 1000).toFixed(1)}s`),
    },
    {
      key: 'cost',
      header: '成本',
      render: (row) => (row.costUsd === null ? '—' : `$${row.costUsd.toFixed(4)}`),
    },
    {
      key: 'status',
      header: '状态',
      render: (row) => STATUS_LABELS[row.status] ?? row.status,
    },
    { key: 'error', header: '错误', render: (row) => row.errorCode ?? '—' },
  ];
  return <DataTable columns={columns} rows={analyses} rowKey={(row) => row.id} />;
}
