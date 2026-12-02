import { useParams } from 'react-router';
import { Link } from 'react-router';

import { useState } from 'react';

import { ErrorState, SkeletonRows } from '../../../components/EmptyState';
import { StatusActions } from './StatusActions';
import { AnalysisActions } from './AnalysisActions';
import { ScorePanel } from './ScorePanel';
import { SourceAndDuplicate } from './SourceAndDuplicate';
import { BasicInfoSection } from './BasicInfoSection';
import { RawContentSection } from './RawContentSection';
import { SummarySection } from './SummarySection';
import { AiCoverageSection } from './AiCoverageSection';
import { buildAnalysisDisplay } from './analysis-display';
import { PlanSection } from './PlanSection';
import { EffortSection } from './EffortSection';
import { RisksSection } from './RisksSection';
import { ScoreBreakdownSection } from './ScoreBreakdownSection';
import { DecisionSection } from './DecisionSection';
import { AnalysesTableSection } from './AnalysesTableSection';
import { Section } from './Section';
import { useChangeStatus, useOpportunity } from '../../../api/opportunities';

// 08-web.md §3.3：商机详情。两栏布局，左栏宽、右栏窄（窄屏堆叠）
export function OpportunityDetailPage(): React.JSX.Element {
  const { id = '' } = useParams();
  const detail = useOpportunity(id);
  const [revived, setRevived] = useState(false);
  const changeStatus = useChangeStatus();

  if (detail.isPending || id === '') return <SkeletonRows rows={8} />;
  if (detail.isError) {
    return <ErrorState message={detail.error.message} onRetry={() => void detail.refetch()} />;
  }
  const data = detail.data;
  if (data === undefined) {
    return <p className="text-sm text-neutral-500">商机不存在。</p>;
  }

  const rejected = data.opportunity.status === 'rejected' && !revived;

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
      {rejected && (
        <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
          <div className="flex items-center justify-between gap-3">
            <span>
              <b>此商机已被自动淘汰。</b>
              {data.opportunity.prefilterReason !== null && (
                <span className="ml-1">理由：{data.opportunity.prefilterReason}</span>
              )}
              （完整决策记录见下方"决策与复盘"）
            </span>
            <button
              type="button"
              onClick={() =>
                changeStatus.mutate(
                  { id, to: 'watching', reason: '误杀找回' },
                  { onSuccess: () => setRevived(true) },
                )
              }
              disabled={changeStatus.isPending}
              className="shrink-0 rounded border border-red-400 px-2 py-0.5 text-xs hover:bg-red-100 disabled:opacity-50"
            >
              误杀？找回 → 留意中
            </button>
          </div>
        </div>
      )}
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
          <Section title="AI 能帮我做什么">
            <AiCoverageSection
              latest={
                data.latestAnalysis === null
                  ? null
                  : buildAnalysisDisplay(
                      data.latestAnalysis.analysis.result,
                      data.latestAnalysis.analysis.type,
                    )
              }
            />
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
