import { useState } from 'react';

import { DECISION_REASONS, type OpportunityStatus } from '@os/shared';

import { useChangeStatus } from '../api/opportunities';
import { STATUS_LABELS } from '../utils/labels';
import { ApiError } from '../api/client';

// 08-web.md §3.3：状态操作对话框——按 STATUS_TRANSITIONS 的目标状态
// 选择原因（DECISION_REASONS[to]）并填写备注
export function StatusChangeDialog({
  id,
  from,
  to,
  onClose,
  onDone,
}: {
  id: string;
  from: OpportunityStatus;
  to: OpportunityStatus;
  onClose: () => void;
  onDone?: () => void;
}): React.JSX.Element {
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const changeStatus = useChangeStatus();

  const reasonOptions: readonly string[] =
    DECISION_REASONS[to as keyof typeof DECISION_REASONS] ?? [];

  const handleSubmit = (): void => {
    setError(null);
    changeStatus.mutate(
      {
        id,
        to,
        reason: reason !== '' ? reason : undefined,
        notes: notes !== '' ? notes : undefined,
      },
      {
        onSuccess: () => {
          onDone?.();
          onClose();
        },
        onError: (err) => {
          setError(err instanceof ApiError ? err.message : '状态更新失败，请重试');
        },
      },
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-md space-y-3 rounded-lg bg-white p-5 shadow-lg">
        <h3 className="text-base font-semibold">
          更改状态：{STATUS_LABELS[from]} → {STATUS_LABELS[to]}
        </h3>
        {reasonOptions.length > 0 && (
          <label className="block space-y-1">
            <span className="text-sm text-neutral-600">原因</span>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded border border-neutral-300 px-2 py-1.5 text-sm"
            >
              <option value="">请选择原因</option>
              {reasonOptions.map((option) => (
                <option key={option} value={option}>
                  {DECISION_REASON_LABELS[option] ?? option}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block space-y-1">
          <span className="text-sm text-neutral-600">备注</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className="w-full rounded border border-neutral-300 px-2 py-1.5 text-sm"
          />
        </label>
        {error !== null && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={changeStatus.isPending}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {changeStatus.isPending ? '保存中…' : '确认'}
          </button>
        </div>
      </div>
    </div>
  );
}

const DECISION_REASON_LABELS: Record<string, string> = {
  budget_too_low: '预算过低',
  scope_unclear: '需求不清晰',
  tech_mismatch: '技术栈不匹配',
  too_much_communication: '沟通成本过高',
  high_risk: '风险过高',
  compliance_concern: '合规风险',
  no_capacity: '没有空闲人力',
  other: '其他',
  high_score: '分数较高',
  good_fit: '能力匹配',
  repeatable: '可复用',
  need_more_info: '需要更多信息',
  waiting_client: '等待客户回复',
  deadline_passed: '已过截止时间',
  source_closed: '来源已关闭',
};
