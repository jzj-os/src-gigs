import { AutomationAnalysisSchema, ProjectAnalysisSchema } from '@os/shared';

// 08-web.md §3.3：从 LLM 分析结果（latestAnalysis.analysis.result，unknown）
// 中提取展示字段。结果经过 schema 校验，不合法时返回 null（分区显示"暂无"）。
export interface AnalysisDisplay {
  readonly summary: string;
  readonly businessGoal: string;
  readonly workflow: string;
  readonly followUpAdvice: string;
  readonly aiCoverage: number | null;
  readonly aiCoverageNote: string;
}

export function buildAnalysisDisplay(
  result: unknown,
  category: string,
): AnalysisDisplay | null {
  if (category === 'development') {
    const parsed = ProjectAnalysisSchema.safeParse(result);
    if (!parsed.success) return null;
    return {
      summary: parsed.data.summary,
      businessGoal: parsed.data.businessGoal,
      workflow: '',
      followUpAdvice: parsed.data.followUpAdvice,
      aiCoverage: parsed.data.aiCoverage,
      aiCoverageNote: parsed.data.aiCoverageNote,
    };
  }
  if (category === 'automation') {
    const parsed = AutomationAnalysisSchema.safeParse(result);
    if (!parsed.success) return null;
    return {
      summary: parsed.data.summary,
      businessGoal: '',
      workflow: parsed.data.workflow.map((step) => step.step).join(' → '),
      followUpAdvice: parsed.data.followUpAdvice,
      aiCoverage: parsed.data.automationCoverage,
      aiCoverageNote: '',
    };
  }
  return null;
}

// 04-scoring.md §8：执行记录工时偏差为比值
// (actualHours - estimatedHumanHours) / estimatedHumanHours，按百分比显示
export function formatDeviation(hoursDeviation: number | null): string {
  if (hoursDeviation === null) return '—';
  const sign = hoursDeviation >= 0 ? '+' : '-';
  return `${sign}${(Math.abs(hoursDeviation) * 100).toFixed(1)}%`;
}
