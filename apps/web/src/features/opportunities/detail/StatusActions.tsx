import { useState } from 'react';
import { STATUS_TRANSITIONS, type OpportunityStatus } from '@os/shared';

import { StatusChangeDialog } from '../../../components/StatusChangeDialog';
import { STATUS_LABELS } from '../../../utils/labels';

// 08-web.md §3.3 右栏：当前状态 + 按 STATUS_TRANSITIONS 的目标状态按钮
export function StatusActions({ status, id }: { status: OpportunityStatus; id: string }): React.JSX.Element {
  const [target, setTarget] = useState<OpportunityStatus | null>(null);
  const targets = STATUS_TRANSITIONS[status] ?? [];
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="mb-2 flex items-center gap-2 text-sm">
        <span className="text-neutral-500">当前状态</span>
        <span className="rounded bg-neutral-100 px-2 py-0.5 font-medium">{STATUS_LABELS[status]}</span>
      </div>
      {targets.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {targets.map((to) => (
            <button
              key={to}
              type="button"
              onClick={() => setTarget(to)}
              className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-50"
            >
              → {STATUS_LABELS[to]}
            </button>
          ))}
        </div>
      )}
      {target !== null && (
        <StatusChangeDialog
          id={id}
          from={status}
          to={target}
          onClose={() => setTarget(null)}
        />
      )}
    </div>
  );
}
