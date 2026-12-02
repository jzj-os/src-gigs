import type { AnalysisDisplay } from './analysis-display';

// 用户需求（2026-12-01）：AI 覆盖率与"哪些环节 AI 能做/哪些必须人工"
// 在详情页显性展示，支撑"能不能用 AI 接这个活"的判断
export function AiCoverageSection({ latest }: { latest: AnalysisDisplay | null }): React.JSX.Element {
  if (latest === null || latest.aiCoverage === null) {
    return <p className="text-sm text-neutral-400">暂无（自动化类任务本身即 AI 可做，项目类任务由分析给出覆盖率）</p>;
  }
  const percent = Math.round(latest.aiCoverage * 100);
  const high = percent >= 50;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="h-2 w-40 overflow-hidden rounded bg-neutral-200">
          <div
            className={`h-full ${high ? 'bg-green-500' : 'bg-amber-500'}`}
            style={{ width: `${percent}%` }}
          />
        </div>
        <span
          className={`rounded px-1.5 py-0.5 text-xs font-medium ${high ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}
        >
          AI 可覆盖 {percent}%
        </span>
      </div>
      <p className="text-sm text-neutral-700">{latest.aiCoverageNote}</p>
    </div>
  );
}
