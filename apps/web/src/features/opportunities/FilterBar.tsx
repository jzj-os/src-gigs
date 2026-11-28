import {
  AnalysisStatusSchema,
  CategorySchema,
  RecommendationSchema,
  OpportunityStatusSchema,
} from '@os/shared';

import {
  ANALYSIS_STATUS_LABELS,
  CATEGORY_LABELS,
  RECOMMENDATION_LABELS,
  SORT_LABELS,
  STATUS_LABELS,
} from '../../utils/labels';
import type { OpportunityFilters } from './list-filters';

// 08-web.md §3.2：筛选栏。多选下拉用原生 details + checkbox 实现。
interface FilterBarProps {
  filters: OpportunityFilters;
  onChange: (next: OpportunityFilters) => void;
  sources: readonly string[];
}

const PAGE_SIZES = [20, 50, 100] as const;
export { PAGE_SIZES };

function MultiSelect<T extends string>({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: { value: T; label: string }[];
  selected: readonly T[];
  onToggle: (value: T) => void;
}): React.JSX.Element {
  return (
    <details className="relative">
      <summary className="cursor-pointer rounded border border-neutral-300 px-2 py-1 text-sm">
        {label}
        {selected.length > 0 ? `（${selected.length}）` : ''}
      </summary>
      <div className="absolute z-10 mt-1 w-44 rounded border border-neutral-200 bg-white p-2 shadow">
        {options.map((option) => (
          <label key={option.value} className="flex items-center gap-2 py-0.5 text-sm">
            <input
              type="checkbox"
              checked={selected.includes(option.value)}
              onChange={() => onToggle(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </details>
  );
}

function toggle<T>(values: readonly T[], value: T): T[] {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}

export function FilterBar({ filters, onChange, sources }: FilterBarProps): React.JSX.Element {
  const set = (partial: Partial<OpportunityFilters>): void =>
    onChange({ ...filters, ...partial, page: 1 });

  const sourceOptions = sources.map((code) => ({ value: code, label: code }));
  const categoryOptions = CategorySchema.options.map((value) => ({
    value,
    label: CATEGORY_LABELS[value],
  }));
  const statusOptions = OpportunityStatusSchema.options.map((value) => ({
    value,
    label: STATUS_LABELS[value],
  }));
  const analysisOptions = AnalysisStatusSchema.options.map((value) => ({
    value,
    label: ANALYSIS_STATUS_LABELS[value],
  }));
  const recommendationOptions = RecommendationSchema.options.map((value) => ({
    value,
    label: RECOMMENDATION_LABELS[value],
  }));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <MultiSelect
        label="来源"
        options={sourceOptions}
        selected={filters.source}
        onToggle={(value) => set({ source: toggle(filters.source, value) })}
      />
      <MultiSelect
        label="分类"
        options={categoryOptions}
        selected={filters.category}
        onToggle={(value) => set({ category: toggle(filters.category, value) })}
      />
      <MultiSelect
        label="业务状态"
        options={statusOptions}
        selected={filters.status}
        onToggle={(value) => set({ status: toggle(filters.status, value) })}
      />
      <MultiSelect
        label="分析状态"
        options={analysisOptions}
        selected={filters.analysisStatus}
        onToggle={(value) => set({ analysisStatus: toggle(filters.analysisStatus, value) })}
      />
      <MultiSelect
        label="推荐等级"
        options={recommendationOptions}
        selected={filters.recommendation}
        onToggle={(value) => set({ recommendation: toggle(filters.recommendation, value) })}
      />
      <label className="flex items-center gap-1 text-sm">
        最低分数
        <input
          type="number"
          min={0}
          max={100}
          value={filters.scoreMin ?? ''}
          onChange={(e) => set({ scoreMin: e.target.value === '' ? null : Number(e.target.value) })}
          className="w-16 rounded border border-neutral-300 px-1 py-1"
        />
      </label>
      <label className="flex items-center gap-1 text-sm">
        <input
          type="checkbox"
          checked={filters.includeExcluded}
          onChange={(e) => set({ includeExcluded: e.target.checked })}
        />
        显示重复与已排除
      </label>
      <label className="flex items-center gap-1 text-sm">
        排序
        <select
          value={filters.sort}
          onChange={(e) => set({ sort: e.target.value as typeof filters.sort })}
          className="rounded border border-neutral-300 px-1 py-1"
        >
          {Object.entries(SORT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
