import { useState } from 'react';

import type { Preference } from '@os/shared';

import { TagInput } from '../../components/TagInput';
import {
  formValuesToPreference,
  preferenceToFormValues,
  type PreferenceFormValues,
} from './settings-form';

// 08-web.md §3.7：偏好表单——技能三列表、工具、目标时薪、最低预算、
// 风险缓冲、平台费率、三组关键词、自动分析、达标分数线、分类最低置信度
export function PreferenceForm({
  preference,
  onSave,
  saving,
}: {
  preference: Preference;
  onSave: (preference: Preference) => void;
  saving: boolean;
}): React.JSX.Element {
  const [values, setValues] = useState<PreferenceFormValues>(() =>
    preferenceToFormValues(preference),
  );
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof PreferenceFormValues>(
    key: K,
    value: PreferenceFormValues[K],
  ): void {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function handleSubmit(e: React.FormEvent): void {
    e.preventDefault();
    const result = formValuesToPreference(values);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setError(null);
    onSave(result.preference);
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-lg border border-neutral-200 bg-white p-4"
    >
      <h2 className="text-base font-semibold">偏好</h2>

      <div className="grid gap-4 lg:grid-cols-3">
        <TagList
          label="擅长技能"
          tags={values.skillsStrong}
          onChange={(t) => update('skillsStrong', t)}
          addLabel="添加擅长技能"
        />
        <TagList
          label="掌握技能"
          tags={values.skillsFamiliar}
          onChange={(t) => update('skillsFamiliar', t)}
          addLabel="添加掌握技能"
        />
        <TagList
          label="回避技能"
          tags={values.skillsAvoid}
          onChange={(t) => update('skillsAvoid', t)}
          addLabel="添加回避技能"
        />
      </div>

      <TagList
        label="工具"
        tags={values.tools}
        onChange={(t) => update('tools', t)}
        addLabel="添加工具"
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <TextField
          label="目标时薪（元）"
          value={values.targetHourlyYuan}
          onChange={(v) => update('targetHourlyYuan', v)}
        />
        <TextField
          label="最低预算（元）"
          value={values.minBudgetYuan}
          onChange={(v) => update('minBudgetYuan', v)}
        />
        <TextField
          label="风险缓冲（0-1）"
          value={values.riskBufferRate}
          onChange={(v) => update('riskBufferRate', v)}
        />
        <TextField
          label="达标分数线"
          value={values.qualifiedThreshold}
          onChange={(v) => update('qualifiedThreshold', v)}
        />
        <TextField
          label="分类最低置信度（0-1）"
          value={values.classificationMinConfidence}
          onChange={(v) => update('classificationMinConfidence', v)}
        />
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium text-neutral-600">各来源平台费率（0-0.5）</h3>
        <div className="flex flex-wrap gap-3">
          {Object.entries(values.platformFeeRates).map(([code, rate]) => (
            <TextField
              key={code}
              label={code}
              value={rate}
              onChange={(v) =>
                update('platformFeeRates', { ...values.platformFeeRates, [code]: v })
              }
            />
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <TagList
          label="开发项目关键词"
          tags={values.developmentKeywords}
          onChange={(t) => update('developmentKeywords', t)}
          addLabel="添加开发关键词"
        />
        <TagList
          label="自动化关键词"
          tags={values.automationKeywords}
          onChange={(t) => update('automationKeywords', t)}
          addLabel="添加自动化关键词"
        />
        <TagList
          label="排除关键词"
          tags={values.excludeKeywords}
          onChange={(t) => update('excludeKeywords', t)}
          addLabel="添加排除关键词"
        />
      </div>

      <label className="flex items-center gap-1.5 text-sm">
        <input
          type="checkbox"
          checked={values.autoAnalyze}
          onChange={(e) => update('autoAnalyze', e.target.checked)}
        />
        新商机自动分析
      </label>

      {error !== null && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="rounded bg-blue-600 px-4 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
      >
        保存设置
      </button>
    </form>
  );
}

function TextField({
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
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded border border-neutral-300 px-2 py-1.5 text-sm"
      />
    </label>
  );
}

function TagList({
  label,
  tags,
  onChange,
  addLabel,
}: {
  label: string;
  tags: readonly string[];
  onChange: (tags: readonly string[]) => void;
  addLabel: string;
}): React.JSX.Element {
  return (
    <div className="space-y-1">
      <span className="text-sm text-neutral-600">{label}</span>
      <TagInput tags={tags} onChange={onChange} ariaLabel={addLabel} />
    </div>
  );
}
