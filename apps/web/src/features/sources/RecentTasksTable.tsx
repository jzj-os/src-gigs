import type { RecentCollectionTaskDTO } from '../../api/sources';
import { DataTable } from '../../components/DataTable';
import { formatAbsoluteTime, formatDurationMs } from '../../utils/time';
import { taskStatusLabel } from '../../utils/labels';

// 08-web.md §3.5：来源卡片内最近 5 次采集任务
export function RecentTasksTable({
  tasks,
}: {
  tasks: readonly RecentCollectionTaskDTO[];
}): React.JSX.Element {
  return (
    <DataTable
      columns={[
        { key: 'status', header: '状态', render: (t) => taskStatusLabel(t.status) },
        { key: 'found', header: '找到', render: (t) => t.itemsFound },
        { key: 'created', header: '新增', render: (t) => t.itemsCreated },
        { key: 'updated', header: '更新', render: (t) => t.itemsUpdated },
        { key: 'skipped', header: '跳过', render: (t) => t.itemsSkipped },
        { key: 'failed', header: '详情失败', render: (t) => t.detailFailed },
        {
          key: 'duration',
          header: '耗时',
          render: (t) => formatDurationMs(durationMsOf(t.startedAt, t.finishedAt)),
        },
        { key: 'started', header: '开始时间', render: (t) => formatAbsoluteTime(t.startedAt) },
      ]}
      rows={tasks}
      rowKey={(t) => t.id}
    />
  );
}

function durationMsOf(startedAt: string, finishedAt: string | null): number | null {
  if (finishedAt === null) return null;
  return new Date(finishedAt).getTime() - new Date(startedAt).getTime();
}
