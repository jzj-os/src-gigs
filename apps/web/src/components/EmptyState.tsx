// 08-web.md §1：空态说明下一步该做什么
export function EmptyState({
  hint,
  action,
}: {
  hint: string;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-neutral-300 bg-white p-10 text-center">
      <p className="text-sm text-neutral-500">{hint}</p>
      {action}
    </div>
  );
}

// 08-web.md §1：错误态显示错误信息和"重试"按钮
export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}): React.JSX.Element {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-red-200 bg-white p-10 text-center">
      <p className="text-sm text-red-600">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-50"
      >
        重试
      </button>
    </div>
  );
}

export function SkeletonRows({ rows = 5 }: { rows?: number }): React.JSX.Element {
  return (
    <div className="space-y-2" aria-hidden>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-8 animate-pulse rounded bg-neutral-100" />
      ))}
    </div>
  );
}
