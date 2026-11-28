import { useState } from 'react';

import type { ScoringPolicy } from '@os/shared';

import { formValuesToPolicy, policyToFormValues, type PolicyFormValues } from './settings-form';

const DEV_LABELS: Record<string, string> = {
  commercialValue: '商业价值',
  techMatch: '技术匹配',
  aiEfficiency: 'AI 效率',
  timeReturn: '时间收益',
  requirementClarity: '需求清晰',
  deliveryRisk: '交付风险',
};

const AUTO_LABELS: Record<string, string> = {
  feasibility: '可行性',
  incomeSpace: '收益空间',
  repeatability: '可复用性',
  humanIntervention: '人工干预',
  complianceRisk: '合规风险',
};

function weightSum(weights: Record<string, string>): number {
  return Object.values(weights).reduce((sum, text) => sum + (Number(text) || 0), 0);
}

// 08-web.md §3.7：评分策略表单——两类权重（显示合计）、unknown 保守分、
// 报价参数、时间收益曲线（点列表编辑）、推荐阈值
export function PolicyForm({
  policy,
  onSave,
  saving,
}: {
  policy: ScoringPolicy;
  onSave: (policy: ScoringPolicy) => void;
  saving: boolean;
}): React.JSX.Element {
  const [values, setValues] = useState<PolicyFormValues>(() => policyToFormValues(policy));
  const [error, setError] = useState<string | null>(null);

  function updateWeight(
    group: 'developmentWeights' | 'automationWeights',
    key: string,
    value: string,
  ): void {
    setValues((prev) => ({ ...prev, [group]: { ...prev[group], [key]: value } }));
  }

  function updateCurve(index: number, field: 'ratio' | 'score', value: string): void {
    setValues((prev) => ({
      ...prev,
      timeReturnCurve: prev.timeReturnCurve.map((point, i) =>
        i === index ? { ...point, [field]: value } : point,
      ),
    }));
  }

  function addCurvePoint(): void {
    setValues((prev) => ({
      ...prev,
      timeReturnCurve: [...prev.timeReturnCurve, { ratio: '', score: '' }],
    }));
  }

  function removeCurvePoint(index: number): void {
    setValues((prev) => ({
      ...prev,
      timeReturnCurve: prev.timeReturnCurve.filter((_, i) => i !== index),
    }));
  }

  function handleSubmit(e: React.FormEvent): void {
    e.preventDefault();
    const result = formValuesToPolicy(values);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setError(null);
    onSave(result.policy);
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-lg border border-neutral-200 bg-white p-4"
    >
      <h2 className="text-base font-semibold">评分策略</h2>

      <div className="grid gap-4 lg:grid-cols-2">
        <WeightGroup
          title={`开发项目权重（合计 ${weightSum(values.developmentWeights)}）`}
          weights={values.developmentWeights}
          labels={DEV_LABELS}
          onChange={(key, value) => updateWeight('developmentWeights', key, value)}
        />
        <WeightGroup
          title={`自动化兼职权重（合计 ${weightSum(values.automationWeights)}）`}
          weights={values.automationWeights}
          labels={AUTO_LABELS}
          onChange={(key, value) => updateWeight('automationWeights', key, value)}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextField
          label="unknown 保守分（0-100）"
          value={values.unknownDimensionScore}
          onChange={(v) => setValues((p) => ({ ...p, unknownDimensionScore: v }))}
        />
        <TextField
          label="不确定性缓冲上限（0-1）"
          value={values.uncertaintyBufferMax}
          onChange={(v) => setValues((p) => ({ ...p, uncertaintyBufferMax: v }))}
        />
        <TextField
          label="报价上浮系数（≥1）"
          value={values.priceHighMultiplier}
          onChange={(v) => setValues((p) => ({ ...p, priceHighMultiplier: v }))}
        />
        <TextField
          label="报价取整（元）"
          value={values.priceRoundingYuan}
          onChange={(v) => setValues((p) => ({ ...p, priceRoundingYuan: v }))}
        />
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium text-neutral-600">
          时间收益曲线（时薪/目标时薪 → 分数，分段线性）
        </h3>
        <div className="space-y-1">
          {values.timeReturnCurve.map((point, index) => (
            <div key={index} className="flex items-center gap-2 text-sm">
              <span className="text-neutral-500">时薪比</span>
              <input
                aria-label={`点 ${index + 1} 时薪比`}
                value={point.ratio}
                onChange={(e) => updateCurve(index, 'ratio', e.target.value)}
                className="w-20 rounded border border-neutral-300 px-2 py-1"
              />
              <span className="text-neutral-500">→ 分数</span>
              <input
                aria-label={`点 ${index + 1} 分数`}
                value={point.score}
                onChange={(e) => updateCurve(index, 'score', e.target.value)}
                className="w-20 rounded border border-neutral-300 px-2 py-1"
              />
              <button
                type="button"
                aria-label={`移除点 ${index + 1}`}
                onClick={() => removeCurvePoint(index)}
                className="text-neutral-500 hover:text-neutral-800"
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={addCurvePoint}
          className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-50"
        >
          添加曲线点
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <TextField
          label="强烈推荐：最低分"
          value={values.strongYesMinScore}
          onChange={(v) => setValues((p) => ({ ...p, strongYesMinScore: v }))}
        />
        <TextField
          label="强烈推荐：最低置信度"
          value={values.strongYesMinConfidence}
          onChange={(v) => setValues((p) => ({ ...p, strongYesMinConfidence: v }))}
        />
        <TextField
          label="推荐：最低分"
          value={values.yesMinScore}
          onChange={(v) => setValues((p) => ({ ...p, yesMinScore: v }))}
        />
        <TextField
          label="一般：最低分"
          value={values.maybeMinScore}
          onChange={(v) => setValues((p) => ({ ...p, maybeMinScore: v }))}
        />
      </div>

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

function WeightGroup({
  title,
  weights,
  labels,
  onChange,
}: {
  title: string;
  weights: Record<string, string>;
  labels: Record<string, string>;
  onChange: (key: string, value: string) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-neutral-600">{title}</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {Object.entries(weights).map(([key, value]) => (
          <TextField
            key={key}
            label={labels[key] ?? key}
            value={value}
            onChange={(v) => onChange(key, v)}
          />
        ))}
      </div>
    </div>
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
