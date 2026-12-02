import { useState } from 'react';
import { useSearchParams } from 'react-router';

import type { Preference, ScoringPolicy } from '@os/shared';

import { ApiError } from '../../api/client';
import { useRescoreAll, useSaveSettings, useSettings } from '../../api/settings';
import { ErrorState, SkeletonRows } from '../../components/EmptyState';
import { PreferenceForm } from './PreferenceForm';
import { ProfileForm } from './ProfileForm';
import { PolicyForm } from './PolicyForm';
import { WebhookSection } from './WebhookSection';

// 设置页：子 tab 由 query param 控制（/settings?tab=profile|preference|policy|webhook，
// 默认个人画像）。
const SETTINGS_TABS = [
  { key: 'profile', label: '个人画像' },
  { key: 'preference', label: '偏好' },
  { key: 'policy', label: '评分策略' },
  { key: 'webhook', label: 'Webhook' },
] as const;

type SettingsTab = (typeof SETTINGS_TABS)[number]['key'];

function parseTab(raw: string | null): SettingsTab {
  return SETTINGS_TABS.some((tab) => tab.key === raw) ? (raw as SettingsTab) : 'profile';
}

// 08-web.md §3.7：设置页——个人画像、偏好、评分策略、Webhook
export function SettingsPage(): React.JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseTab(searchParams.get('tab'));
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

  function switchTab(next: SettingsTab): void {
    setSearchParams(next === 'profile' ? {} : { tab: next }, { replace: true });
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
      <div className="flex gap-1 border-b border-neutral-200">
        {SETTINGS_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => switchTab(item.key)}
            className={`rounded-t px-3 py-1.5 text-sm ${
              tab === item.key
                ? 'border border-b-0 border-neutral-200 bg-white font-medium text-blue-700'
                : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'profile' && (
        <ProfileForm
          preference={settings.data.preference}
          saving={save.isPending}
          onSave={(preference) => handleSave(preference, settings.data?.policy as ScoringPolicy)}
        />
      )}
      {tab === 'preference' && (
        <PreferenceForm
          preference={settings.data.preference}
          saving={save.isPending}
          onSave={(preference) => handleSave(preference, settings.data?.policy as ScoringPolicy)}
        />
      )}
      {tab === 'policy' && (
        <PolicyForm
          policy={settings.data.policy}
          saving={save.isPending}
          onSave={(policy) => handleSave(settings.data?.preference as Preference, policy)}
        />
      )}
      {tab === 'webhook' && <WebhookSection />}
    </div>
  );
}
