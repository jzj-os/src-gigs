import { useState } from 'react';
import type { UpsertExecutionRequest } from '@os/shared';

import { useUpsertExecution } from '../../../api/opportunities';
import type { OpportunityDetailDTO } from '../../../api/opportunities';
import { formatMoney } from '../../../utils/format';
import { formatAbsoluteTime } from '../../../utils/time';
import { STATUS_LABELS } from '../../../utils/labels';
import { formatDeviation } from './analysis-display';

type DetailDTO = OpportunityDetailDTO;

// 08-web.md §3.3 左栏 8：决策与复盘。决策时间线；accepted/completed 时显示
// 执行记录表单，保存后显示实际时薪和估算偏差
export function DecisionSection({
  id,
  status,
  decisions,
  execution,
}: {
  id: string;
  status: string;
  decisions: DetailDTO['decisions'];
  execution: DetailDTO['execution'];
}): React.JSX.Element {
  const showForm = status === 'accepted' || status === 'completed';
  return (
    <div className="space-y-3">
      <ol className="space-y-1 border-l-2 border-neutral-200 pl-3 text-xs">
        {decisions.length === 0 && <li className="text-neutral-500">暂无决策记录。</li>}
        {decisions.map((decision) => (
          <li key={decision.id} className="relative">
            <span className="absolute -left-[19px] top-1 size-2 rounded-full bg-neutral-400" />
            <span className="text-neutral-500">{formatAbsoluteTime(decision.createdAt)}</span>{' '}
            {STATUS_LABELS[decision.fromStatus as keyof typeof STATUS_LABELS] ??
              decision.fromStatus}
            {' → '}
            <span className="font-medium">
              {STATUS_LABELS[decision.toStatus as keyof typeof STATUS_LABELS] ?? decision.toStatus}
            </span>
            {decision.reason !== null && (
              <span className="text-neutral-500">（{decision.reason}）</span>
            )}
            {decision.notes !== null && <div className="text-neutral-600">{decision.notes}</div>}
          </li>
        ))}
      </ol>
      {showForm && <ExecutionForm id={id} execution={execution} />}
    </div>
  );
}

function ExecutionForm({
  id,
  execution,
}: {
  id: string;
  execution: DetailDTO['execution'];
}): React.JSX.Element {
  const upsert = useUpsertExecution(id);
  const [form, setForm] = useState({
    contract:
      execution?.contractCents !== undefined && execution.contractCents !== null
        ? String(execution.contractCents / 100)
        : '',
    platformFee: String((execution?.platformFeeCents ?? 0) / 100),
    toolCost: String((execution?.toolCostCents ?? 0) / 100),
    otherCost: String((execution?.otherCostCents ?? 0) / 100),
    actualHours:
      execution?.actualHours !== undefined && execution.actualHours !== null
        ? String(execution.actualHours)
        : '',
    deliveryStatus: execution?.deliveryStatus ?? 'in_progress',
    reviewNotes: execution?.reviewNotes ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const set = (partial: Partial<typeof form>): void => setForm({ ...form, ...partial });

  const handleSubmit = (): void => {
    setError(null);
    const body: UpsertExecutionRequest = {
      contractCents: form.contract === '' ? null : Math.round(Number(form.contract) * 100),
      platformFeeCents: Math.round(Number(form.platformFee) * 100),
      toolCostCents: Math.round(Number(form.toolCost) * 100),
      otherCostCents: Math.round(Number(form.otherCost) * 100),
      actualHours: form.actualHours === '' ? null : Number(form.actualHours),
      deliveryStatus: form.deliveryStatus as UpsertExecutionRequest['deliveryStatus'],
      reviewNotes: form.reviewNotes === '' ? null : form.reviewNotes,
    };
    upsert.mutate(body as Record<string, unknown>, {
      onError: (err) => setError(err.message),
    });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
      className="space-y-2 rounded border border-neutral-100 p-3"
    >
      <h4 className="text-xs font-semibold text-neutral-500">执行记录</h4>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <InputField
          label="成交金额（元）"
          value={form.contract}
          onChange={(value) => set({ contract: value })}
        />
        <InputField
          label="平台费（元）"
          value={form.platformFee}
          onChange={(value) => set({ platformFee: value })}
        />
        <InputField
          label="工具成本（元）"
          value={form.toolCost}
          onChange={(value) => set({ toolCost: value })}
        />
        <InputField
          label="其他成本（元）"
          value={form.otherCost}
          onChange={(value) => set({ otherCost: value })}
        />
        <InputField
          label="实际工时（小时）"
          value={form.actualHours}
          onChange={(value) => set({ actualHours: value })}
        />
        <label className="block space-y-1">
          <span className="text-xs text-neutral-500">交付状态</span>
          <select
            value={form.deliveryStatus}
            onChange={(e) => set({ deliveryStatus: e.target.value })}
            className="input-base"
          >
            <option value="in_progress">进行中</option>
            <option value="delivered">已交付</option>
            <option value="cancelled">已取消</option>
          </select>
        </label>
      </div>
      <label className="block space-y-1">
        <span className="text-xs text-neutral-500">复盘备注</span>
        <textarea
          value={form.reviewNotes}
          onChange={(e) => set({ reviewNotes: e.target.value })}
          rows={2}
          className="input-base"
        />
      </label>
      {error !== null && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center justify-between">
        <Actuals execution={execution} />
        <button
          type="submit"
          disabled={upsert.isPending}
          className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {upsert.isPending ? '保存中…' : '保存执行记录'}
        </button>
      </div>
    </form>
  );
}

// 保存成功后回显实际净收入、实际时薪、工时偏差（07 §3.1 withActuals）
function Actuals({ execution }: { execution: DetailDTO['execution'] }): React.JSX.Element {
  if (execution === null) return <div />;
  return (
    <div className="text-xs text-neutral-600">
      实际净收入 {formatMoney(execution.actualNetCents)}· 实际时薪{' '}
      {execution.actualHourlyCents === null ? '—' : formatMoney(execution.actualHourlyCents)}·
      工时偏差 {formatDeviation(execution.hoursDeviation)}
    </div>
  );
}

function InputField({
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
      <span className="text-xs text-neutral-500">{label}</span>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="input-base"
      />
    </label>
  );
}
