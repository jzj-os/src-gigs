import { analysisStatusLabel, recommendationLabel } from '../utils/labels';
import { scoreBadgeClass } from '../utils/score';
import type { OpportunityListItemDTO } from '../api/opportunities';

// 08-web.md §3.2：分数彩色徽章；未分析显示状态文字
export function ScoreBadge({ item }: { item: OpportunityListItemDTO }): React.JSX.Element {
  if (item.latestScore === null) {
    return (
      <span className="inline-block rounded px-2 py-0.5 text-xs text-neutral-500">
        {analysisStatusLabel(item.analysisStatus)}
      </span>
    );
  }
  return (
    <span
      className={`inline-block rounded px-2 py-0.5 text-sm font-semibold ${scoreBadgeClass(item.latestScore)}`}
    >
      {item.latestScore}
    </span>
  );
}

export { recommendationLabel };
