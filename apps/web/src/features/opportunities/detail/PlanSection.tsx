import { AutomationAnalysisSchema, ProjectAnalysisSchema } from '@os/shared';

import type { LatestAnalysisDTO } from '../../../api/opportunities';

// 08-web.md §3.3 左栏 4：方案。development：功能范围、交付物、隐含需求、
// 技术栈、模块、实现思路；automation：流程步骤表、输入/输出/验收、工具链、
// 人工检查点
export function PlanSection({ latest }: { latest: LatestAnalysisDTO | null }): React.JSX.Element {
  if (latest === null) return <p className="text-neutral-500">暂无方案。</p>;
  if (latest.analysis.type === 'development') {
    const parsed = ProjectAnalysisSchema.safeParse(latest.analysis.result);
    if (!parsed.success) return <p className="text-neutral-500">方案数据无法解析。</p>;
    const data = parsed.data;
    return (
      <div className="space-y-3">
        <ListBlock title="功能范围" items={data.functionalScope} />
        <ListBlock title="交付物" items={data.deliverables} />
        <ListBlock title="隐含需求" items={data.implicitRequirements} />
        <ListBlock title="技术栈" items={data.technicalPlan.stack} />
        <ListBlock title="模块" items={data.technicalPlan.modules} />
        <div>
          <h4 className="mb-1 text-xs font-semibold text-neutral-500">实现思路</h4>
          <p>{data.technicalPlan.approach}</p>
        </div>
      </div>
    );
  }
  const parsed = AutomationAnalysisSchema.safeParse(latest.analysis.result);
  if (!parsed.success) return <p className="text-neutral-500">方案数据无法解析。</p>;
  const data = parsed.data;
  return (
    <div className="space-y-3">
      <table className="w-full border text-xs">
        <thead>
          <tr className="bg-neutral-50 text-left">
            <th className="border px-2 py-1">步骤</th>
            <th className="border px-2 py-1">可自动化程度</th>
            <th className="border px-2 py-1">方法</th>
          </tr>
        </thead>
        <tbody>
          {data.workflow.map((step) => (
            <tr key={step.step}>
              <td className="border px-2 py-1">{step.step}</td>
              <td className="border px-2 py-1">{AUTOMATABLE_LABELS[step.automatable]}</td>
              <td className="border px-2 py-1">{METHOD_LABELS[step.method]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ListBlock title="输入" items={data.inputRequirements} />
      <ListBlock title="输出" items={data.outputRequirements} />
      <ListBlock title="验收标准" items={data.acceptanceCriteria} />
      <ListBlock title="工具链" items={data.toolchain} />
      <ListBlock title="人工检查点" items={data.humanCheckpoints} />
    </div>
  );
}

const AUTOMATABLE_LABELS: Record<string, string> = {
  full: '完全可自动化',
  partial: '部分可自动化',
  manual: '人工',
};

const METHOD_LABELS: Record<string, string> = {
  script: '脚本',
  rpa: 'RPA',
  llm: 'LLM',
  agent: 'Agent',
  human: '人工',
};

function ListBlock({
  title,
  items,
}: {
  title: string;
  items: readonly string[];
}): React.JSX.Element {
  if (items.length === 0) return <div />;
  return (
    <div>
      <h4 className="mb-1 text-xs font-semibold text-neutral-500">{title}</h4>
      <ul className="list-disc pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
