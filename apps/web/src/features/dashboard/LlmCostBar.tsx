// 08-web.md §3.1：LLM 今日成本 / 预算进度条
export function LlmCostBar({
  costUsd,
  budgetUsd,
}: {
  costUsd: number;
  budgetUsd: number;
}): React.JSX.Element {
  const ratio = budgetUsd > 0 ? Math.min(costUsd / budgetUsd, 1) : 0;
  const percent = Math.round(ratio * 100);
  const barColor = ratio >= 1 ? 'bg-red-500' : ratio >= 0.8 ? 'bg-yellow-500' : 'bg-blue-500';
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="font-semibold">LLM 今日成本</span>
        <span className="text-neutral-600">
          ${costUsd.toFixed(2)} / ${budgetUsd.toFixed(2)}（{percent}%）
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100">
        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
