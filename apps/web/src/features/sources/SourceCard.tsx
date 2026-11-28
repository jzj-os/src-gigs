import { useState } from 'react';

import { ApiError } from '../../api/client';
import {
  useCollectSource,
  usePatchSource,
  useResumeSource,
  type SourceWithTasksDTO,
} from '../../api/sources';
import { ScheduleConfirmDialog } from '../../components/ConfirmDialog';
import { formatRelativeTime } from '../../utils/time';
import { sessionStatusLabel } from '../../utils/labels';
import { LoginGuide } from './LoginGuide';
import { RecentTasksTable } from './RecentTasksTable';
import { SourceConfigSection } from './SourceConfigSection';

const SESSION_DOT_CLASS: Record<SourceWithTasksDTO['sessionStatus'], string> = {
  logged_in: 'bg-green-500',
  logged_out: 'bg-red-500',
  challenge: 'bg-yellow-500',
  unknown: 'bg-neutral-400',
};

// 08-web.md §3.5：每个来源一张卡片
export function SourceCard({ source }: { source: SourceWithTasksDTO }): React.JSX.Element {
  const [confirmSchedule, setConfirmSchedule] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const patch = usePatchSource();
  const collect = useCollectSource();
  const resume = useResumeSource();

  const needsLogin =
    source.enabled && source.sessionStatus !== 'logged_in' && source.code !== 'manual';
  const showResume = source.pausedReason !== null;

  function toggleEnabled(): void {
    setActionError(null);
    patch.mutate({ code: source.code, patch: { enabled: !source.enabled } });
  }

  function toggleSchedule(next: boolean): void {
    setActionError(null);
    // 设计未覆盖：关闭定时开关无需确认；开启前弹确认对话框
    if (next) {
      setConfirmSchedule(true);
      return;
    }
    patch.mutate({ code: source.code, patch: { scheduleEnabled: false } });
  }

  function handleCollect(): void {
    setActionError(null);
    collect.mutate(source.code, {
      onError: (err) => setActionError(err instanceof ApiError ? err.message : '采集请求失败'),
    });
  }

  function handleResume(): void {
    setActionError(null);
    resume.mutate(source.code, {
      onError: (err) => setActionError(err instanceof ApiError ? err.message : '恢复失败'),
    });
  }

  return (
    <section className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-base font-semibold">{source.name}</h2>
        <span
          title={sessionStatusLabel(source.sessionStatus)}
          className={`inline-block h-2.5 w-2.5 rounded-full ${SESSION_DOT_CLASS[source.sessionStatus]}`}
        />
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={source.enabled} onChange={toggleEnabled} />
          启用
        </label>
        <label className="flex items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            checked={source.scheduleEnabled}
            onChange={(e) => toggleSchedule(e.target.checked)}
          />
          定时采集
        </label>
        <span className="text-sm text-neutral-500">
          最近采集：{formatRelativeTime(source.lastCollectedAt)}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {showResume && (
            <button
              type="button"
              onClick={handleResume}
              disabled={resume.isPending}
              className="rounded border border-yellow-500 px-3 py-1 text-sm text-yellow-700 hover:bg-yellow-50"
            >
              恢复
            </button>
          )}
          <button
            type="button"
            onClick={handleCollect}
            disabled={collect.isPending}
            className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
          >
            立即采集
          </button>
        </div>
      </div>

      {source.pausedReason !== null && (
        <p className="text-sm text-red-600">已暂停：{source.pausedReason}</p>
      )}
      {needsLogin && <LoginGuide code={source.code} />}
      {actionError !== null && <p className="text-sm text-red-600">{actionError}</p>}

      <RecentTasksTable tasks={source.recentTasks} />
      <SourceConfigSection source={source} />

      {confirmSchedule && (
        <ScheduleConfirmDialog
          onCancel={() => setConfirmSchedule(false)}
          onConfirm={() => {
            setConfirmSchedule(false);
            patch.mutate({ code: source.code, patch: { scheduleEnabled: true } });
          }}
        />
      )}
    </section>
  );
}
