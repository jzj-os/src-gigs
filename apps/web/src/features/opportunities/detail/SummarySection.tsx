import { buildAnalysisDisplay } from './analysis-display';
import type { LatestAnalysisDTO } from '../../../api/opportunities';

// 08-web.md §3.3 左栏 3：分析摘要（summary、businessGoal / workflow、followUpAdvice）
export function SummarySection({
  latest,
}: {
  latest: LatestAnalysisDTO | null;
}): React.JSX.Element {
  const display =
    latest === null ? null : buildAnalysisDisplay(latest.analysis.result, latest.analysis.type);
  if (display === null) {
    return <p className="text-neutral-500">暂无分析摘要。</p>;
  }
  return (
    <div className="space-y-2">
      <p>{display.summary}</p>
      {display.businessGoal !== '' && (
        <p>
          <span className="text-neutral-500">业务目标：</span>
          {display.businessGoal}
        </p>
      )}
      {display.workflow !== '' && (
        <p>
          <span className="text-neutral-500">流程：</span>
          {display.workflow}
        </p>
      )}
      {display.followUpAdvice !== '' && (
        <p>
          <span className="text-neutral-500">跟进建议：</span>
          {display.followUpAdvice}
        </p>
      )}
    </div>
  );
}
