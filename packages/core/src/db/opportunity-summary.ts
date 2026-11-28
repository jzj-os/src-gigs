// 07-api.md §3.5：集成摘要视图（GET /integrations/opportunities/:id）。
// 不含完整描述、详情正文；summary/risks/questions 来自 latestScoreId 对应的 Analysis.result；
// recommendedPriceCents 来自 Score.economics.price.recommendedCents（仅 development 有）。
import type { Db } from './client';

export interface SummaryRisk {
  readonly type: string;
  readonly severity: string;
  readonly description: string;
}

export interface OpportunitySummary {
  readonly id: string;
  readonly title: string;
  readonly sourceCode: string;
  readonly sourceUrl: string | null;
  readonly category: string;
  readonly status: string;
  readonly budgetText: string | null;
  readonly deadlineAt: Date | null;
  readonly score: number | null;
  readonly recommendation: string | null;
  readonly summary: string | null;
  readonly hourlyCents: number | null;
  readonly recommendedPriceCents: number | null;
  readonly topRisks: readonly SummaryRisk[] | null;
  readonly customerQuestions: readonly string[] | null;
}

const TOP_RISK_COUNT = 3;
const TOP_QUESTION_COUNT = 5;

function asStringArray(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((v) => typeof v === 'string')
    ? (value as string[])
    : null;
}

function asRisks(value: unknown): SummaryRisk[] | null {
  if (!Array.isArray(value)) return null;
  const risks: SummaryRisk[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return null;
    const record = item as Record<string, unknown>;
    const description = record['description'];
    if (typeof description !== 'string') return null;
    risks.push({
      type: typeof record['type'] === 'string' ? record['type'] : 'other',
      severity: typeof record['severity'] === 'string' ? record['severity'] : 'medium',
      description,
    });
  }
  return risks;
}

function summaryFromResult(result: unknown): {
  summary: string | null;
  topRisks: readonly SummaryRisk[] | null;
  customerQuestions: readonly string[] | null;
} {
  if (typeof result !== 'object' || result === null) {
    return { summary: null, topRisks: null, customerQuestions: null };
  }
  const record = result as Record<string, unknown>;
  const summary = typeof record['summary'] === 'string' ? record['summary'] : null;
  const risks = asRisks(record['risks']);
  const questions = asStringArray(record['customerQuestions']);
  return {
    summary,
    topRisks: risks === null ? null : risks.slice(0, TOP_RISK_COUNT),
    customerQuestions: questions === null ? null : questions.slice(0, TOP_QUESTION_COUNT),
  };
}

function recommendedPriceCents(economics: unknown): number | null {
  if (typeof economics !== 'object' || economics === null) return null;
  const price = (economics as Record<string, unknown>)['price'];
  if (typeof price !== 'object' || price === null) return null;
  const recommended = (price as Record<string, unknown>)['recommendedCents'];
  return typeof recommended === 'number' ? recommended : null;
}

export async function getOpportunitySummary(
  db: Db,
  id: string,
): Promise<OpportunitySummary | null> {
  const opportunity = await db.opportunity.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      sourceUrl: true,
      category: true,
      status: true,
      budgetText: true,
      deadlineAt: true,
      latestScore: true,
      latestRecommendation: true,
      latestHourlyCents: true,
      latestScoreId: true,
      source: { select: { code: true } },
    },
  });
  if (opportunity === null) return null;

  const score =
    opportunity.latestScoreId === null
      ? null
      : await db.score.findUnique({
          where: { id: opportunity.latestScoreId },
          select: { analysis: { select: { result: true } }, economics: true },
        });
  const detail = summaryFromResult(score?.analysis.result);

  return {
    id: opportunity.id,
    title: opportunity.title,
    sourceCode: opportunity.source.code,
    sourceUrl: opportunity.sourceUrl,
    category: opportunity.category,
    status: opportunity.status,
    budgetText: opportunity.budgetText,
    deadlineAt: opportunity.deadlineAt,
    score: opportunity.latestScore,
    recommendation: opportunity.latestRecommendation,
    summary: detail.summary,
    hourlyCents: opportunity.latestHourlyCents,
    recommendedPriceCents: recommendedPriceCents(score?.economics),
    topRisks: detail.topRisks,
    customerQuestions: detail.customerQuestions,
  };
}
