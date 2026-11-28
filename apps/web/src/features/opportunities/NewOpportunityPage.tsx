import { useState } from 'react';
import { useNavigate } from 'react-router';

import { ApiError } from '../../api/client';
import { useCreateOpportunity } from '../../api/opportunities';

// 08-web.md §3.4：手动录入。三个 Tab（链接/文本/字段，默认文本）、
// "录入后立即分析"勾选（默认勾选）、提交成功跳详情页。
// 链接无法采集（422）时提示并自动切换到文本 Tab。
type Tab = 'url' | 'text' | 'fields';

const TABS: { key: Tab; label: string }[] = [
  { key: 'url', label: '粘贴链接' },
  { key: 'text', label: '粘贴文本' },
  { key: 'fields', label: '填写字段' },
];

export function NewOpportunityPage(): React.JSX.Element {
  const navigate = useNavigate();
  const create = useCreateOpportunity();
  const [tab, setTab] = useState<Tab>('text');
  const [analyze, setAnalyze] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (body: Record<string, unknown>): void => {
    setError(null);
    create.mutate(
      { ...body, analyze: body.kind === 'url' ? undefined : analyze },
      {
        onSuccess: (opportunity) => {
          void navigate(`/opportunities/${opportunity.id}`);
        },
        onError: (err) => {
          setError(err instanceof ApiError ? err.message : '录入失败，请重试');
          if (err instanceof ApiError && err.status === 422 && tab === 'url') {
            setTab('text');
          }
        },
      },
    );
  };

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-xl font-semibold">手动录入</h1>
      <div className="flex gap-1 border-b border-neutral-200">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`rounded-t px-3 py-1.5 text-sm ${
              tab === item.key
                ? 'bg-white font-semibold text-blue-600'
                : 'bg-neutral-100 text-neutral-600'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'url' && <UrlForm onSubmit={handleSubmit} submitting={create.isPending} />}
      {tab === 'text' && <TextForm onSubmit={handleSubmit} submitting={create.isPending} />}
      {tab === 'fields' && <FieldsForm onSubmit={handleSubmit} submitting={create.isPending} />}
      {tab !== 'url' && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={analyze} onChange={(e) => setAnalyze(e.target.checked)} />
          录入后立即分析
        </label>
      )}
      {error !== null && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

type SubmitHandler = (body: Record<string, unknown>) => void;

function UrlForm({
  onSubmit,
  submitting,
}: {
  onSubmit: SubmitHandler;
  submitting: boolean;
}): React.JSX.Element {
  const [url, setUrl] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ kind: 'url', url });
      }}
      className="space-y-2 rounded-lg border border-neutral-200 bg-white p-4"
    >
      <input
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="粘贴需求详情页链接"
        required
        className="input-base"
      />
      <SubmitButton submitting={submitting} />
    </form>
  );
}

function TextForm({
  onSubmit,
  submitting,
}: {
  onSubmit: SubmitHandler;
  submitting: boolean;
}): React.JSX.Element {
  const [text, setText] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ kind: 'text', text });
      }}
      className="space-y-2 rounded-lg border border-neutral-200 bg-white p-4"
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={12}
        placeholder="粘贴完整需求文本（10–20000 字，标题取首行前 60 字）"
        required
        className="input-base"
      />
      <SubmitButton submitting={submitting} />
    </form>
  );
}

function FieldsForm({
  onSubmit,
  submitting,
}: {
  onSubmit: SubmitHandler;
  submitting: boolean;
}): React.JSX.Element {
  const [form, setForm] = useState({
    title: '',
    description: '',
    budgetMin: '',
    budgetMax: '',
    durationDays: '',
    deadlineAt: '',
    tags: '',
    sourceUrl: '',
  });
  const set = (partial: Partial<typeof form>): void => setForm({ ...form, ...partial });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          kind: 'fields',
          title: form.title,
          description: form.description,
          budgetMinCents:
            form.budgetMin === '' ? undefined : Math.round(Number(form.budgetMin) * 100),
          budgetMaxCents:
            form.budgetMax === '' ? undefined : Math.round(Number(form.budgetMax) * 100),
          durationDays: form.durationDays === '' ? undefined : Number(form.durationDays),
          deadlineAt: form.deadlineAt === '' ? undefined : new Date(form.deadlineAt).toISOString(),
          tags:
            form.tags === ''
              ? undefined
              : form.tags
                  .split(',')
                  .map((tag) => tag.trim())
                  .filter((tag) => tag !== ''),
          sourceUrl: form.sourceUrl === '' ? undefined : form.sourceUrl,
        });
      }}
      className="space-y-2 rounded-lg border border-neutral-200 bg-white p-4"
    >
      <input
        value={form.title}
        onChange={(e) => set({ title: e.target.value })}
        placeholder="标题"
        required
        className="input-base"
      />
      <textarea
        value={form.description}
        onChange={(e) => set({ description: e.target.value })}
        rows={8}
        placeholder="需求描述"
        required
        className="input-base"
      />
      <div className="grid grid-cols-2 gap-2">
        <input
          type="number"
          value={form.budgetMin}
          onChange={(e) => set({ budgetMin: e.target.value })}
          placeholder="预算下限（元）"
          className="input-base"
        />
        <input
          type="number"
          value={form.budgetMax}
          onChange={(e) => set({ budgetMax: e.target.value })}
          placeholder="预算上限（元）"
          className="input-base"
        />
        <input
          type="number"
          value={form.durationDays}
          onChange={(e) => set({ durationDays: e.target.value })}
          placeholder="工期（天）"
          className="input-base"
        />
        <input
          type="datetime-local"
          value={form.deadlineAt}
          onChange={(e) => set({ deadlineAt: e.target.value })}
          className="input-base"
        />
        <input
          value={form.tags}
          onChange={(e) => set({ tags: e.target.value })}
          placeholder="标签（逗号分隔）"
          className="input-base"
        />
        <input
          type="url"
          value={form.sourceUrl}
          onChange={(e) => set({ sourceUrl: e.target.value })}
          placeholder="原帖链接（可选）"
          className="input-base"
        />
      </div>
      <SubmitButton submitting={submitting} />
    </form>
  );
}

function SubmitButton({ submitting }: { submitting: boolean }): React.JSX.Element {
  return (
    <button
      type="submit"
      disabled={submitting}
      className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
    >
      {submitting ? '提交中…' : '提交'}
    </button>
  );
}
