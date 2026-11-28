import { useState } from 'react';

import { ApiError } from '../../api/client';
import { useRescoreAll, useSaveSettings, useSettings } from '../../api/settings';
import type { Preference, ScoringPolicy } from '@os/shared';
import { ErrorState, SkeletonRows } from '../../components/EmptyState';
import { PreferenceForm } from './PreferenceForm';
import { PolicyForm } from './PolicyForm';
import { WebhookSection } from './WebhookSection';

// 08-web.md §3.7：设置页——偏好、评分策略、Webhook
export function SettingsPage(): React.JSX.Element {
  const settings = useSettings();
  const save = useSaveSettings();
  const rescore = useRescoreAll();
  const [notice, setNotice] = useState<string | null>(null);

  if (settings.isPending) return <SkeletonRows rows={6} />;
  if (settings.isError || settings.data === undefined) {
    return (
      <ErrorState
        message={settings.error?.message ?? '加载失败'}
        onRetry={() => void settings.refetch()}
      />
    );
  }

  function handleSave(preference: Preference, policy: ScoringPolicy): void {
    save.mutate(
      { preference, policy },
      {
        onSuccess: () => {
          setNotice('已保存，新分析将使用新设置');
        },
        onError: (err) => {
          setNotice(err instanceof ApiError ? err.message : '保存失败，请重试');
        },
      },
    );
  }

  function handleRescore(): void {
    rescore.mutate(undefined, {
      onSuccess: () => setNotice('已入队，全部商机将按新设置重新计算评分'),
      onError: (err) => setNotice(err instanceof ApiError ? err.message : '入队失败'),
    });
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">设置</h1>
      {notice !== null && (
        <div className="flex flex-wrap items-center gap-3 rounded border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800">
          <span>{notice}</span>
          <button
            type="button"
            onClick={handleRescore}
            disabled={rescore.isPending}
            className="rounded border border-green-400 px-2 py-0.5 text-xs hover:bg-green-100 disabled:opacity-50"
          >
            按新设置重算全部
          </button>
        </div>
      )}
      <PreferenceForm
        preference={settings.data.preference}
        saving={save.isPending}
        onSave={(preference) => handleSave(preference, settings.data?.policy as ScoringPolicy)}
      />
      <PolicyForm
        policy={settings.data.policy}
        saving={save.isPending}
        onSave={(policy) => handleSave(settings.data?.preference as Preference, policy)}
      />
      <WebhookSection />
    </div>
  );
}
