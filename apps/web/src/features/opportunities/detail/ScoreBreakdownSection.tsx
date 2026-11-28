import { useState } from 'react';
import type { ScoreDimension } from '@os/shared';

import { parseBreakdown } from './ScorePanel';
import type { LatestAnalysisDTO } from '../../../api/opportunities';

// 08-web.md §3.3 左栏 7：评分明细。每个维度：名称、权重、分数条、置信度、
// 来源、证据展开；unknown 维度灰色并注明"信息不足，按保守分计"；
// 否决原因；扣分说明
export function ScoreBreakdownSection({
  latest,
}: {
  latest: LatestAnalysisDTO | null;
}): React.JSX.Element {
  const breakdown = latest === null ? null : parseBreakdown(latest.score.breakdown);
  if (breakdown === null) return <p className="text-neutral-500">暂无评分明细。</p>;

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {breakdown.dimensions.map((dimension) => (
          <DimensionRow key={dimension.key} dimension={dimension} />
        ))}
      </ul>
      {breakdown.vetoReasons.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs font-semibold text-red-600">否决原因</h4>
          <ul className="list-disc pl-5 text-xs text-red-600">
            {breakdown.vetoReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
      {breakdown.penalties.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs font-semibold text-neutral-500">扣分说明</h4>
          <ul className="list-disc pl-5 text-xs text-neutral-600">
            {breakdown.penalties.map((penalty) => (
              <li key={penalty}>{penalty}</li>
            ))}
          </ul>
        </div>
      )}
      {breakdown.missingInformation.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs font-semibold text-neutral-500">信息缺口</h4>
          <ul className="list-disc pl-5 text-xs text-neutral-600">
            {breakdown.missingInformation.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function DimensionRow({ dimension }: { dimension: ScoreDimension }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const unknownClass = dimension.unknown ? 'text-neutral-400' : '';
  return (
    <li
      className={`rounded border border-neutral-100 p-2 ${dimension.unknown ? 'bg-neutral-50' : ''}`}
    >
      <div className="flex items-center gap-2 text-xs">
        <span className={`font-medium ${unknownClass}`}>{dimension.label}</span>
        <span className="text-neutral-400">权重 {(dimension.weight * 100).toFixed(0)}%</span>
        {dimension.unknown && (
          <span className="rounded bg-neutral-200 px-1 text-neutral-500">信息不足，按保守分计</span>
        )}
        <span className="ml-auto text-neutral-500">
          {dimension.source === 'llm' ? 'AI 判断' : '计算'}· 置信度{' '}
          {(dimension.confidence * 100).toFixed(0)}%
        </span>
        <span className="w-8 text-right font-semibold">{dimension.score}</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
        <div
          className={`h-full rounded-full ${dimension.unknown ? 'bg-neutral-300' : 'bg-blue-500'}`}
          style={{ width: `${dimension.score}%` }}
        />
      </div>
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="mt-1 text-xs text-blue-600 underline"
      >
        {expanded ? '收起证据' : `证据（${dimension.evidence.length}）`}
      </button>
      {expanded && (
        <ul className="mt-1 list-disc pl-5 text-xs text-neutral-600">
          {dimension.evidence.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </li>
  );
}
