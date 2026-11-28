import {
  EconomicsSchema,
  ScoreBreakdownSchema,
  type ScoreBreakdown,
  type Economics,
} from '@os/shared';

import { formatMoney, formatMoneyRange } from '../../../utils/format';
import { recommendationLabel } from '../../../utils/labels';
import { buildAnalysisDisplay } from './analysis-display';
import type { LatestAnalysisDTO } from '../../../api/opportunities';

// 08-web.md §3.3 右栏：总分大数字 + 推荐等级 + 置信度 + 关键数字
export function ScorePanel({ latest }: { latest: LatestAnalysisDTO | null }): React.JSX.Element {
  if (latest === null) {
    return (
      <div className="rounded-lg border border-neutral-200 bg-white p-4 text-sm text-neutral-500">
        还没有评分。点击"重新分析"开始分析。
      </div>
    );
  }
  const economics = EconomicsSchema.safeParse(latest.score.economics);
  const display = buildAnalysisDisplay(latest.analysis.result, latest.analysis.type);
  const aiCoverage = display?.aiCoverage ?? null;
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-neutral-200 bg-white p-4">
        <div className="flex items-baseline gap-3">
          <span className="text-4xl font-bold">{latest.score.totalScore}</span>
          <span
            className={`rounded px-2 py-0.5 text-sm font-semibold ${recommendationClass(latest.score.recommendation)}`}
          >
            {recommendationLabel(latest.score.recommendation)}
          </span>
        </div>
        <div className="mt-1 text-xs text-neutral-500">
          置信度 {(latest.score.confidence * 100).toFixed(0)}%
        </div>
      </div>
      <KeyNumbers economics={economics.success ? economics.data : null} aiCoverage={aiCoverage} />
    </div>
  );
}

function recommendationClass(recommendation: string): string {
  if (recommendation === 'strong_yes') return 'bg-green-100 text-green-700';
  if (recommendation === 'yes') return 'bg-blue-100 text-blue-700';
  if (recommendation === 'maybe') return 'bg-yellow-100 text-yellow-700';
  return 'bg-neutral-100 text-neutral-600';
}

export function parseBreakdown(breakdown: unknown): ScoreBreakdown | null {
  const parsed = ScoreBreakdownSchema.safeParse(breakdown);
  return parsed.success ? parsed.data : null;
}

export function parseEconomics(economics: unknown): Economics | null {
  const parsed = EconomicsSchema.safeParse(economics);
  return parsed.success ? parsed.data : null;
}

function KeyNumbers({
  economics,
  aiCoverage,
}: {
  economics: Economics | null;
  aiCoverage: number | null;
}): React.JSX.Element {
  const rows: { label: string; value: string }[] = [];
  if (economics?.price !== undefined) {
    rows.push({
      label: '建议报价区间',
      value: formatMoneyRange(economics.price.floorCents, economics.price.highCents),
    });
  }
  if (economics !== null) {
    rows.push({ label: '预计净收入', value: formatMoney(economics.netIncomeCents) });
    rows.push({ label: '预计人工工时', value: `${economics.humanHours.toFixed(1)} 小时` });
    rows.push({ label: '预计时薪', value: formatMoney(economics.hourlyNetCents) });
  }
  if (aiCoverage !== null) {
    rows.push({ label: 'AI 覆盖率', value: `${(aiCoverage * 100).toFixed(0)}%` });
  }
  if (rows.length === 0) return <div />;
  return (
    <dl className="grid grid-cols-2 gap-2 rounded-lg border border-neutral-200 bg-white p-4 text-sm">
      {rows.map((row) => (
        <div key={row.label}>
          <dt className="text-xs text-neutral-500">{row.label}</dt>
          <dd className="font-medium">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
