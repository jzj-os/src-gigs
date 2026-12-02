import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { useChangeStatus, useOpportunities, useOpportunity } from '../../api/opportunities';
import type { OpportunityListItemDTO } from '../../api/opportunities';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/EmptyState';
import { BudgetText } from '../../components/Money';
import { RelativeTime } from '../../components/RelativeTime';
import { scoreBadgeClass } from '../../utils/score';
import { aiModeOf, workPeriodOfTags } from '../../utils/opportunity-display';
import { sourceLabel } from '../../utils/labels';
import { advanceQueue } from './feed-queue';

// 机会流：一张卡一条未处理（status=new）商机，按 AI 机会分排序，
// 用户只做「关注 / 拒绝」二选一（可跳过）。
const FEED_FILTERS = { status: ['new'], sort: 'score', page: 1, pageSize: 20 } as const;
const DESC_PREVIEW_LENGTH = 200;

export function FeedPage(): React.JSX.Element {
  const opportunities = useOpportunities(FEED_FILTERS);
  const changeStatus = useChangeStatus();
  const [index, setIndex] = useState(0);
  const items = opportunities.data?.items ?? [];
  const current = index >= 0 && index < items.length ? items[index] : undefined;
  // 列表接口不带描述字段，当前卡的详情按需取一次
  const detail = useOpportunity(current?.id ?? '');

  // 数据变化（关注/拒绝后失效重取、获取下一批）时索引归零：
  // 重取后新队列头部正好是原下一条，推进与归零在视觉上无缝衔接
  useEffect(() => {
    setIndex(0);
  }, [opportunities.data]);

  if (opportunities.isPending) return <SkeletonRows rows={6} />;
  if (opportunities.isError) {
    return (
      <ErrorState
        message={opportunities.error.message}
        onRetry={() => void opportunities.refetch()}
      />
    );
  }

  if (items.length === 0) {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">机会流</h1>
        <EmptyState
          hint="没有待处理的新商机了"
          action={
            <div className="flex gap-2">
              <Link
                to="/opportunities/new"
                className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700"
              >
                手动录入
              </Link>
              <Link
                to="/opportunities"
                className="rounded border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50"
              >
                去列表
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  if (current === undefined) {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">机会流</h1>
        <EmptyState
          hint={`本批 ${items.length} 条已看完`}
          action={
            <button
              type="button"
              onClick={() => {
                setIndex(0);
                void opportunities.refetch();
              }}
              className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700"
            >
              获取下一批
            </button>
          }
        />
      </div>
    );
  }

  return (
    <FeedCard
      item={current}
      description={(detail.data?.opportunity.description ?? '').slice(0, DESC_PREVIEW_LENGTH)}
      position={{ index, total: items.length }}
      deciding={changeStatus.isPending && changeStatus.variables?.id === current.id}
      onDecide={(to) =>
        changeStatus.mutate(
          { id: current.id, to, reason: to === 'watching' ? 'feed关注' : 'feed拒绝' },
          { onSuccess: () => setIndex((prev) => advanceQueue(prev, items.length)) },
        )
      }
      onSkip={() => setIndex((prev) => advanceQueue(prev, items.length))}
    />
  );
}

function FeedCard({
  item,
  description,
  position,
  deciding,
  onDecide,
  onSkip,
}: {
  item: OpportunityListItemDTO;
  description: string;
  position: { readonly index: number; readonly total: number };
  deciding: boolean;
  onDecide: (to: 'watching' | 'rejected') => void;
  onSkip: () => void;
}): React.JSX.Element {
  const aiMode = aiModeOf(item.category ?? 'unknown');
  const workPeriod = workPeriodOfTags(item.tags);
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">机会流</h1>
        <span className="text-sm text-neutral-500">
          第 {position.index + 1} / {position.total} 条
        </span>
      </div>
      <article className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold">{item.title}</h2>
          {item.latestScore !== null && (
            <span className="flex shrink-0 items-center gap-1">
              <span
                className={`inline-block rounded px-2 py-0.5 text-sm font-semibold ${scoreBadgeClass(item.latestScore)}`}
              >
                {item.latestScore}
              </span>
              {aiMode !== null && (
                <span className="inline-block rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-700">
                  {aiMode}
                </span>
              )}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-neutral-500">
          <span>{sourceLabel(item.sourceCode)}</span>
          <span>·</span>
          {item.publishedAt !== null ? (
            <RelativeTime date={item.publishedAt} />
          ) : (
            <span>{workPeriod ?? '时间未知'}</span>
          )}
          <span>·</span>
          <BudgetText
            minCents={item.budgetMinCents}
            maxCents={item.budgetMaxCents}
            budgetText={item.budgetText}
          />
        </div>
        {item.publishedAt === null && workPeriod !== null && (
          <p className="text-sm text-neutral-500">工作日期：{workPeriod}</p>
        )}
        {description !== '' && (
          <p className="whitespace-pre-wrap text-sm text-neutral-700">{description}</p>
        )}
        <div className="flex items-center justify-between">
          <Link to={`/opportunities/${item.id}`} className="text-sm text-blue-600 hover:underline">
            看详情
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onDecide('watching')}
              disabled={deciding}
              className="rounded bg-green-600 px-4 py-1.5 text-sm text-white hover:bg-green-700 disabled:opacity-50"
            >
              关注
            </button>
            <button
              type="button"
              onClick={() => onDecide('rejected')}
              disabled={deciding}
              className="rounded bg-red-600 px-4 py-1.5 text-sm text-white hover:bg-red-700 disabled:opacity-50"
            >
              拒绝
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50"
            >
              跳过
            </button>
          </div>
        </div>
      </article>
    </div>
  );
}
