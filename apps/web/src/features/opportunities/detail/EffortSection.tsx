import { AutomationAnalysisSchema, ProjectAnalysisSchema } from '@os/shared';

import { parseEconomics } from './ScorePanel';
import { formatMoney } from '../../../utils/format';
import type { LatestAnalysisDTO } from '../../../api/opportunities';

// 08-web.md §3.3 左栏 5：工作量与收益。工时分项表、成本、费率、计算假设、
// flags（budget_below_floor 红色提示）
export function EffortSection({ latest }: { latest: LatestAnalysisDTO | null }): React.JSX.Element {
  if (latest === null) return <p className="text-neutral-500">暂无工作量估算。</p>;
  const economics = parseEconomics(latest.score.economics);
  const rows = effortRows(latest);
  const assumptions = assumptionRows(latest);
  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <table className="w-full border text-xs">
          <thead>
            <tr className="bg-neutral-50 text-left">
              <th className="border px-2 py-1">分项</th>
              <th className="border px-2 py-1">工时（小时）</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td className="border px-2 py-1">{row.label}</td>
                <td className="border px-2 py-1">{row.hours}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {economics !== null && (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Stat label="外部成本" value={formatMoney(economics.externalCostCents)} />
          <Stat label="平台费率" value={`${(economics.feeRate * 100).toFixed(0)}%`} />
          <Stat label="预计净收入" value={formatMoney(economics.netIncomeCents)} />
          <Stat label="预计时薪" value={formatMoney(economics.hourlyNetCents)} />
        </div>
      )}
      {assumptions.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs font-semibold text-neutral-500">计算假设</h4>
          <ul className="list-disc pl-5 text-xs">
            {assumptions.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {economics !== null && economics.flags.length > 0 && (
        <ul className="space-y-1">
          {economics.flags.map((flag) => (
            <li
              key={flag}
              className={`rounded px-2 py-1 text-xs ${flag === 'budget_below_floor' ? 'bg-red-100 text-red-700' : 'bg-neutral-100 text-neutral-600'}`}
            >
              {FLAG_LABELS[flag] ?? flag}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const FLAG_LABELS: Record<string, string> = {
  budget_below_floor: '预算低于保本价',
};

type EffortRow = { readonly label: string; readonly hours: number | string };

function effortRows(latest: LatestAnalysisDTO): readonly EffortRow[] {
  if (latest.analysis.type === 'development') {
    const parsed = ProjectAnalysisSchema.safeParse(latest.analysis.result);
    if (!parsed.success) return [];
    const effort = parsed.data.estimatedEffort;
    return [
      { label: '开发', hours: effort.developmentHours },
      { label: '测试', hours: effort.testingHours },
      { label: '部署', hours: effort.deploymentHours },
      { label: '沟通', hours: effort.communicationHours },
    ];
  }
  const parsed = AutomationAnalysisSchema.safeParse(latest.analysis.result);
  if (!parsed.success) return [];
  const effort = parsed.data.effort;
  return [
    { label: '一次性搭建', hours: effort.setupHours },
    { label: '每次人工', hours: effort.humanHoursPerRun },
    { label: '预计执行次数', hours: effort.runs },
  ];
}

function assumptionRows(latest: LatestAnalysisDTO): readonly string[] {
  const fromEconomics = parseEconomics(latest.score.economics)?.assumptions ?? [];
  return fromEconomics;
}

function Stat({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div className="rounded border border-neutral-100 p-2">
      <div className="text-xs text-neutral-500">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}
