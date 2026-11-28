import { useParams } from 'react-router';
import { Link } from 'react-router';

import { ErrorState, SkeletonRows } from '../../../components/EmptyState';
import { StatusActions } from './StatusActions';
import { AnalysisActions } from './AnalysisActions';
import { ScorePanel } from './ScorePanel';
import { SourceAndDuplicate } from './SourceAndDuplicate';
import { BasicInfoSection } from './BasicInfoSection';
import { RawContentSection } from './RawContentSection';
import { SummarySection } from './SummarySection';
import { PlanSection } from './PlanSection';
import { EffortSection } from './EffortSection';
import { RisksSection } from './RisksSection';
import { ScoreBreakdownSection } from './ScoreBreakdownSection';
import { DecisionSection } from './DecisionSection';
import { AnalysesTableSection } from './AnalysesTableSection';
import { Section } from './Section';
import { useOpportunity } from '../../../api/opportunities';

// 08-web.md §3.3：商机详情。两栏布局，左栏宽、右栏窄（窄屏堆叠）
export function OpportunityDetailPage(): React.JSX.Element {
  const { id = '' } = useParams();
  const detail = useOpportunity(id);

  if (detail.isPending || id === '') return <SkeletonRows rows={8} />;
  if (detail.isError) {
    return <ErrorState message={detail.error.message} onRetry={() => void detail.refetch()} />;
  }
  const data = detail.data;
  if (data === undefined) {
    return <p className="text-sm text-neutral-500">商机不存在。</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="max-w-2xl truncate text-xl font-semibold" title={data.opportunity.title}>
          {data.opportunity.title}
        </h1>
        <Link to="/opportunities" className="text-sm text-blue-600 underline">
          返回列表
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-3">
          <Section title="基本信息">
            <BasicInfoSection opportunity={data.opportunity} />
          </Section>
          <Section title="原始需求">
            <RawContentSection opportunity={data.opportunity} />
          </Section>
          <Section title="分析摘要">
            <SummarySection latest={data.latestAnalysis} />
          </Section>
          <Section title="方案">
            <PlanSection latest={data.latestAnalysis} />
          </Section>
          <Section title="工作量与收益">
            <EffortSection latest={data.latestAnalysis} />
          </Section>
          <Section title="风险与待确认">
            <RisksSection latest={data.latestAnalysis} />
          </Section>
          <Section title="评分明细">
            <ScoreBreakdownSection latest={data.latestAnalysis} />
          </Section>
          <Section title="决策与复盘">
            <DecisionSection
              id={id}
              status={data.opportunity.status}
              decisions={data.decisions}
              execution={data.execution}
            />
          </Section>
          <Section title="分析记录" defaultOpen={false}>
            <AnalysesTableSection analyses={data.analyses} />
          </Section>
        </div>
        <div className="space-y-3">
          <ScorePanel latest={data.latestAnalysis} />
          <StatusActions id={id} status={data.opportunity.status} />
          <AnalysisActions id={id} analysisStatus={data.opportunity.analysisStatus} />
          <SourceAndDuplicate opportunity={data.opportunity} duplicateOf={data.duplicateOf} />
        </div>
      </div>
    </div>
  );
}
