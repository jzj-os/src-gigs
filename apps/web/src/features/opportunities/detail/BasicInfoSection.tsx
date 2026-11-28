import { useState } from 'react';

import { CategorySchema } from '@os/shared';
import type { UpdateOpportunityRequest } from '@os/shared';

import { useUpdateOpportunity } from '../../../api/opportunities';
import type { OpportunityDetailDTO } from '../../../api/opportunities';
import { CATEGORY_LABELS } from '../../../utils/labels';
import { formatAbsoluteTime } from '../../../utils/time';
import { isoToLocalInput, localInputToIso, yuanToCents } from '../../../utils/form-values';

type FieldsDTO = OpportunityDetailDTO['opportunity'];

// 08-web.md §3.3 左栏 1：基本信息，可编辑；userEditedFields 中的字段显示
// "已人工修正"
export function BasicInfoSection({ opportunity }: { opportunity: FieldsDTO }): React.JSX.Element {
  const [editing, setEditing] = useState(false);
  const edited = opportunity.userEditedFields;

  if (!editing) {
    return (
      <SectionShell opportunity={opportunity} edited={edited} onEdit={() => setEditing(true)} />
    );
  }
  return <EditForm opportunity={opportunity} onDone={() => setEditing(false)} />;
}

function SectionShell({
  opportunity,
  edited,
  onEdit,
}: {
  opportunity: FieldsDTO;
  edited: readonly string[];
  onEdit: () => void;
}): React.JSX.Element {
  const rows: { key: string; label: string; value: string }[] = [
    { key: 'title', label: '标题', value: opportunity.title },
    {
      key: 'description',
      label: '描述',
      value:
        opportunity.description.slice(0, 120) + (opportunity.description.length > 120 ? '…' : ''),
    },
    {
      key: 'budgetMinCents',
      label: '预算下限',
      value:
        opportunity.budgetMinCents === null
          ? '—'
          : String(opportunity.budgetMinCents / 100) + ' 元',
    },
    {
      key: 'budgetMaxCents',
      label: '预算上限',
      value:
        opportunity.budgetMaxCents === null
          ? '—'
          : String(opportunity.budgetMaxCents / 100) + ' 元',
    },
    {
      key: 'durationDays',
      label: '工期',
      value: opportunity.durationDays === null ? '—' : `${opportunity.durationDays} 天`,
    },
    {
      key: 'deadlineAt',
      label: '截止时间',
      value: opportunity.deadlineAt === null ? '—' : formatAbsoluteTime(opportunity.deadlineAt),
    },
    {
      key: 'category',
      label: '分类',
      value:
        CATEGORY_LABELS[opportunity.category as keyof typeof CATEGORY_LABELS] ??
        opportunity.category,
    },
    {
      key: 'tags',
      label: '标签',
      value: opportunity.tags.length > 0 ? opportunity.tags.join('、') : '—',
    },
  ];
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button
          type="button"
          onClick={onEdit}
          className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-50"
        >
          编辑
        </button>
      </div>
      <dl className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {rows.map((row) => (
          <div key={row.key}>
            <dt className="text-xs text-neutral-500">
              {row.label}
              {edited.includes(row.key) && (
                <span className="ml-1 rounded bg-orange-100 px-1 text-orange-700">已人工修正</span>
              )}
            </dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function EditForm({
  opportunity,
  onDone,
}: {
  opportunity: FieldsDTO;
  onDone: () => void;
}): React.JSX.Element {
  const update = useUpdateOpportunity(opportunity.id);
  const [form, setForm] = useState({
    title: opportunity.title,
    description: opportunity.description,
    budgetMin: opportunity.budgetMinCents === null ? '' : String(opportunity.budgetMinCents / 100),
    budgetMax: opportunity.budgetMaxCents === null ? '' : String(opportunity.budgetMaxCents / 100),
    durationDays: opportunity.durationDays === null ? '' : String(opportunity.durationDays),
    deadlineAt: opportunity.deadlineAt === null ? '' : isoToLocalInput(opportunity.deadlineAt),
    category: opportunity.category,
    tags: opportunity.tags.join(','),
  });
  const [error, setError] = useState<string | null>(null);

  const set = (partial: Partial<typeof form>): void => setForm({ ...form, ...partial });

  const handleSubmit = (): void => {
    setError(null);
    const patch: UpdateOpportunityRequest = {};
    if (form.title !== opportunity.title) patch.title = form.title;
    if (form.description !== opportunity.description) patch.description = form.description;
    const min = yuanToCents(form.budgetMin);
    if (min !== opportunity.budgetMinCents) patch.budgetMinCents = min;
    const max = yuanToCents(form.budgetMax);
    if (max !== opportunity.budgetMaxCents) patch.budgetMaxCents = max;
    const duration = form.durationDays === '' ? null : Number(form.durationDays);
    if (duration !== opportunity.durationDays) patch.durationDays = duration;
    const deadline = localInputToIso(form.deadlineAt);
    if (deadline !== opportunity.deadlineAt) {
      patch.deadlineAt = deadline;
    }
    const tags =
      form.tags === ''
        ? []
        : form.tags
            .split(',')
            .map((tag) => tag.trim())
            .filter((tag) => tag !== '');
    if (JSON.stringify(tags) !== JSON.stringify(opportunity.tags)) patch.tags = tags;
    if (form.category !== opportunity.category && CategorySchema.safeParse(form.category).success) {
      patch.category = form.category as UpdateOpportunityRequest['category'];
    }
    update.mutate(patch as Record<string, unknown>, {
      onSuccess: onDone,
      onError: (err) => setError(err.message),
    });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
      className="space-y-2"
    >
      <Field label="标题">
        <input
          value={form.title}
          onChange={(e) => set({ title: e.target.value })}
          className="input-base"
        />
      </Field>
      <Field label="描述">
        <textarea
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
          rows={4}
          className="input-base"
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="预算下限（元）">
          <input
            type="number"
            value={form.budgetMin}
            onChange={(e) => set({ budgetMin: e.target.value })}
            className="input-base"
          />
        </Field>
        <Field label="预算上限（元）">
          <input
            type="number"
            value={form.budgetMax}
            onChange={(e) => set({ budgetMax: e.target.value })}
            className="input-base"
          />
        </Field>
        <Field label="工期（天）">
          <input
            type="number"
            value={form.durationDays}
            onChange={(e) => set({ durationDays: e.target.value })}
            className="input-base"
          />
        </Field>
        <Field label="截止时间">
          <input
            type="datetime-local"
            value={form.deadlineAt}
            onChange={(e) => set({ deadlineAt: e.target.value })}
            className="input-base"
          />
        </Field>
        <Field label="分类">
          <select
            value={form.category}
            onChange={(e) => set({ category: e.target.value })}
            className="input-base"
          >
            {CategorySchema.options.map((value) => (
              <option key={value} value={value}>
                {CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="标签（逗号分隔）">
          <input
            value={form.tags}
            onChange={(e) => set({ tags: e.target.value })}
            className="input-base"
          />
        </Field>
      </div>
      {error !== null && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onDone}
          className="rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-50"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={update.isPending}
          className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {update.isPending ? '保存中…' : '保存'}
        </button>
      </div>
    </form>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-neutral-500">{label}</span>
      {children}
    </label>
  );
}
