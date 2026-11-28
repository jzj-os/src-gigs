import { useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../../api/client';
import type { DashboardSourceDTO } from '../../api/dashboard';
import { RelativeTime } from '../../components/RelativeTime';

const SESSION_DOT_CLASS: Record<DashboardSourceDTO['sessionStatus'], string> = {
  unknown: 'bg-neutral-300',
  logged_in: 'bg-green-500',
  logged_out: 'bg-red-500',
  challenge: 'bg-yellow-500',
};

function useCollectSource() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => api(`/sources/${code}/collect`, { method: 'POST', body: '{}' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

// 08-web.md §3.1：来源状态卡（会话状态圆点、最近采集时间、暂停原因、"立即采集"按钮）
export function SourceStatusCard({
  sources,
}: {
  sources: readonly DashboardSourceDTO[];
}): React.JSX.Element {
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <h2 className="mb-3 text-sm font-semibold">来源状态</h2>
      {sources.length === 0 ? (
        <p className="text-sm text-neutral-500">还没有来源，去来源管理启用采集，或手动录入</p>
      ) : (
        <ul className="space-y-3">
          {sources.map((source) => (
            <SourceRow key={source.code} source={source} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SourceRow({ source }: { source: DashboardSourceDTO }): React.JSX.Element {
  const collect = useCollectSource();
  return (
    <li className="flex items-center gap-2 text-sm">
      <span
        className={`inline-block size-2 shrink-0 rounded-full ${SESSION_DOT_CLASS[source.sessionStatus]}`}
        title={source.sessionStatus}
      />
      <span className="min-w-0 flex-1 truncate" title={source.name}>
        {source.name}
      </span>
      {source.pausedReason !== null && (
        <span className="truncate text-xs text-red-600" title={source.pausedReason}>
          {source.pausedReason}
        </span>
      )}
      <span className="shrink-0 text-xs text-neutral-500">
        <RelativeTime date={source.lastCollectedAt} />
      </span>
      <button
        type="button"
        disabled={!source.enabled || collect.isPending}
        onClick={() => collect.mutate(source.code)}
        className="shrink-0 rounded border border-neutral-300 px-2 py-0.5 text-xs hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        立即采集
      </button>
      {collect.isError && <span className="text-xs text-red-600">{collect.error.message}</span>}
    </li>
  );
}
