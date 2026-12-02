import { Link } from 'react-router';

import { useOpportunities } from '../../api/opportunities';
import { Money } from '../../components/Money';
import { aiModeOf } from '../../utils/opportunity-display';

// 用户需求（2026-12-02）：统一 AI 机会分排序，拉开差距，聚焦 Top 5
export function AiTopFive(): React.JSX.Element {
  const query = useOpportunities({
    status: ['new', 'following', 'watching'],
    category: ['automation'],
    sort: 'score',
    page: 1,
    pageSize: 5,
  });
  const ranked = (query.data?.items ?? []).filter((item) => item.latestScore !== null);
  if (ranked.length === 0) {
    return (
      <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-700">
        🎯 AI 机会榜：暂无已评分商机——等待每小时采集与分析，或手动触发"分析"。
      </div>
    );
  }
  const medal = ['🥇', '🥈', '🥉', '4', '5'];
  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50">
      <div className="border-b border-indigo-100 px-3 py-2 text-sm font-medium text-indigo-700">
        🎯 AI 机会 Top {ranked.length}（我建AI：搭个系统替你做，按机会分排序）
      </div>
      <ol className="divide-y divide-indigo-100">
        {ranked.map((item, index) => {
          const mode = aiModeOf(item.category ?? 'unknown');
          return (
            <li key={item.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="w-6 shrink-0 text-center font-medium text-indigo-600">
                {medal[index]}
              </span>
              <Link
                to={`/opportunities/${item.id}`}
                className="min-w-0 flex-1 truncate font-medium hover:text-blue-600"
                title={item.title}
              >
                {item.title}
              </Link>
              {mode !== null && (
                <span className="shrink-0 rounded bg-indigo-100 px-1 py-0.5 text-xs text-indigo-600">
                  {mode}
                </span>
              )}
              <Money cents={item.latestHourlyCents} />
              <span className="w-14 shrink-0 rounded bg-green-100 px-1 py-0.5 text-center text-xs font-medium text-green-700">
                {item.latestScore} 分
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
