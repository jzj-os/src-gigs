import { useState } from 'react';

// 08-web.md §3.5：定时采集开关开启前的确认对话框
export function ScheduleConfirmDialog({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}): React.JSX.Element {
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-md space-y-4 rounded-lg bg-white p-5 shadow-lg">
        <h3 className="text-base font-semibold">开启定时采集</h3>
        <p className="text-sm text-neutral-600">
          请确认已阅读该平台服务条款，自动访问符合平台规则
        </p>
        {error !== null && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              onConfirm();
            }}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700"
          >
            确认开启
          </button>
        </div>
      </div>
    </div>
  );
}
