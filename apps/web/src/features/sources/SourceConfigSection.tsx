import { useEffect, useState } from 'react';

import type { SourceConfig } from '@os/shared';

import { ApiError } from '../../api/client';
import { usePatchSource } from '../../api/sources';
import {
  configToFormValues,
  formValuesToConfig,
  type SourceConfigFormValues,
} from './source-config-form';

// 08-web.md §3.5：配置折叠区。SourceConfigSchema 各字段表单，listUrls 多行输入
export function SourceConfigSection({
  source,
}: {
  source: { code: string; config: SourceConfig };
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<SourceConfigFormValues>(() =>
    configToFormValues(source.config),
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const patch = usePatchSource();

  // 切换来源时重置表单草稿
  useEffect(() => {
    setValues(configToFormValues(source.config));
    setError(null);
  }, [source.code, source.config]);

  function update(key: keyof SourceConfigFormValues, value: string | boolean): void {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function handleSave(): void {
    const result = formValuesToConfig(values);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setError(null);
    patch.mutate(
      { code: source.code, patch: { config: result.config } },
      {
        onSuccess: () => {
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2000);
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : '保存失败，请重试'),
      },
    );
  }

  return (
    <details className="rounded border border-neutral-200">
      <summary
        onClick={() => setOpen((prev) => !prev)}
        className="cursor-pointer px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
      >
        配置
      </summary>
      {open && (
        <div className="space-y-3 border-t border-neutral-200 p-3">
          <label className="block space-y-1">
            <span className="text-sm text-neutral-600">列表页链接（每行一条）</span>
            <textarea
              value={values.listUrlsText}
              onChange={(e) => update('listUrlsText', e.target.value)}
              rows={3}
              className="w-full rounded border border-neutral-300 px-2 py-1.5 font-mono text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-sm text-neutral-600">
              搜索关键词（每行一个；支持的来源会转成搜索链接，如 Boss直聘）
            </span>
            <textarea
              value={values.searchKeywordsText}
              onChange={(e) => update('searchKeywordsText', e.target.value)}
              rows={4}
              className="w-full rounded border border-neutral-300 px-2 py-1.5 text-sm"
            />
          </label>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <NumberField
              label="每次采集条数"
              value={values.maxItemsPerRun}
              onChange={(v) => update('maxItemsPerRun', v)}
            />
            <NumberField
              label="每次采集页数"
              value={values.maxPagesPerRun}
              onChange={(v) => update('maxPagesPerRun', v)}
            />
            <NumberField
              label="抓取间隔（毫秒）"
              value={values.minIntervalMs}
              onChange={(v) => update('minIntervalMs', v)}
            />
            <label className="block space-y-1">
              <span className="text-sm text-neutral-600">定时 Cron</span>
              <input
                value={values.scheduleCron}
                onChange={(e) => update('scheduleCron', e.target.value)}
                className="w-full rounded border border-neutral-300 px-2 py-1.5 text-sm"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-neutral-600">
            <input
              type="checkbox"
              checked={values.headedCollection}
              onChange={(e) => update('headedCollection', e.target.checked)}
            />
            有头采集（弹窗浏览器窗口；猪八戒等风控平台需要）
          </label>
          {error !== null && <p className="text-sm text-red-600">{error}</p>}
          {saved && <p className="text-sm text-green-700">已保存</p>}
          <button
            type="button"
            onClick={handleSave}
            disabled={patch.isPending}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
          >
            保存配置
          </button>
        </div>
      )}
    </details>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}): React.JSX.Element {
  return (
    <label className="block space-y-1">
      <span className="text-sm text-neutral-600">{label}</span>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded border border-neutral-300 px-2 py-1.5 text-sm"
      />
    </label>
  );
}
