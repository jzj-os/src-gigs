import { Link } from 'react-router';

import type { OpportunityListItemDTO } from '../../api/opportunities';
import { ScoreBadge } from '../../components/ScoreBadge';
import { Money } from '../../components/Money';
import { RelativeTime } from '../../components/RelativeTime';
import { recommendationLabel, sourceLabel } from '../../utils/labels';

// 08-web.md §3.1：高价值商机 Top 5（标题、来源、分数徽章、推荐等级、预估时薪、截止时间）
export function TopOpportunities({
  items,
}: {
  items: readonly OpportunityListItemDTO[];
}): React.JSX.Element {
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <h2 className="mb-3 text-sm font-semibold">高价值商机 Top 5</h2>
      {items.length === 0 ? (
        <p className="text-sm text-neutral-500">暂无分析过的商机</p>
      ) : (
        <ul className="divide-y divide-neutral-100">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 py-2">
              <Link
                to={`/opportunities/${item.id}`}
                className="min-w-0 flex-1 truncate hover:text-blue-600"
                title={item.title}
              >
                {item.title}
              </Link>
              <span className="shrink-0 text-xs text-neutral-500">
                {sourceLabel(item.sourceCode)}
              </span>
              <ScoreBadge item={item} />
              <span className="w-16 shrink-0 text-xs text-neutral-600">
                {recommendationLabel(item.latestRecommendation) || '—'}
              </span>
              <span className="w-20 shrink-0 text-xs text-neutral-600">
                <Money cents={item.latestHourlyCents} />
              </span>
              <span className="w-16 shrink-0 text-xs text-neutral-500">
                <RelativeTime date={item.deadlineAt} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
