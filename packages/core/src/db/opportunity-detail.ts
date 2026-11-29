import { EconomicsSchema } from '@os/shared';

import type { Db } from './client';

export interface AnalysisSummary {
  readonly id: string;
  readonly type: string;
  readonly status: string;
  readonly modelId: string;
  readonly skillVersion: string;
  readonly promptHash: string;
  readonly attempts: number;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly costUsd: number | null;
  readonly durationMs: number | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: Date;
}

export interface DecisionRecord {
  readonly id: string;
  readonly fromStatus: string;
  readonly toStatus: string;
  readonly reason: string | null;
  readonly notes: string | null;
  readonly actor: string;
  readonly createdAt: Date;
}

export interface DuplicateOfInfo {
  readonly id: string;
  readonly title: string;
  readonly sourceCode: string;
}

export interface OpportunityExecution {
  readonly id: string;
  readonly opportunityId: string;
  readonly contractCents: number | null;
  readonly platformFeeCents: number;
  readonly toolCostCents: number;
  readonly otherCostCents: number;
  readonly actualHours: number | null;
  readonly deliveryStatus: string;
  readonly reviewNotes: string | null;
  readonly updatedAt: Date;
  /** 接单前最近一次 Score 的 economics.humanHours，用于 hoursDeviation（04 §8） */
  readonly estimatedHumanHours: number | null;
}

export interface OpportunityDetail {
  readonly opportunity: {
    readonly id: string;
    readonly sourceId: string;
    readonly sourceCode: string;
    readonly sourceExternalId: string | null;
    readonly sourceUrl: string | null;
    readonly fingerprint: string;
    readonly contentHash: string;
    readonly duplicateOfId: string | null;
    readonly title: string;
    readonly description: string;
    readonly detailText: string | null;
    readonly rawPayload: unknown;
    readonly budgetMinCents: number | null;
    readonly budgetMaxCents: number | null;
    readonly budgetText: string | null;
    readonly durationDays: number | null;
    readonly publishedAt: Date | null;
    readonly deadlineAt: Date | null;
    readonly tags: readonly string[];
    readonly userEditedFields: readonly string[];
    readonly category: string;
    readonly categoryByUser: boolean;
    readonly prefilterReason: string | null;
    readonly status: string;
    readonly analysisStatus: string;
    readonly analysisError: string | null;
    readonly latestScoreId: string | null;
    readonly latestScore: number | null;
    readonly latestRecommendation: string | null;
    readonly latestHourlyCents: number | null;
    readonly analyzedContentHash: string | null;
    readonly firstSeenAt: Date;
    readonly lastSeenAt: Date;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    /** contentHash != analyzedContentHash 且分析过 → 列表/详情显示"需求已更新"（03 §3.4） */
    readonly contentChanged: boolean;
  };
  readonly latestAnalysis: {
    readonly analysis: {
      readonly id: string;
      readonly type: string;
      readonly status: string;
      readonly modelId: string;
      readonly skillVersion: string;
      readonly promptHash: string;
      readonly attempts: number;
      readonly inputTokens: number | null;
      readonly outputTokens: number | null;
      readonly costUsd: number | null;
      readonly durationMs: number | null;
      readonly errorCode: string | null;
      readonly errorMessage: string | null;
      readonly createdAt: Date;
    };
    readonly score: {
      readonly id: string;
      readonly totalScore: number;
      readonly confidence: number;
      readonly recommendation: string;
      readonly breakdown: unknown;
      readonly economics: unknown;
      readonly inputSnapshot: unknown;
      readonly scoringVersion: string;
      readonly createdAt: Date;
    };
  } | null;
  readonly analyses: readonly AnalysisSummary[];
  readonly duplicateOf: DuplicateOfInfo | null;
  readonly decisions: readonly DecisionRecord[];
  readonly execution: OpportunityExecution | null;
}

export async function getOpportunityDetail(db: Db, id: string): Promise<OpportunityDetail | null> {
  const opportunity = await db.opportunity.findUnique({
    where: { id },
    include: {
      source: { select: { code: true } },
      analyses: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          type: true,
          status: true,
          modelId: true,
          skillVersion: true,
          promptHash: true,
          attempts: true,
          inputTokens: true,
          outputTokens: true,
          costUsd: true,
          durationMs: true,
          errorCode: true,
          errorMessage: true,
          createdAt: true,
        },
      },
      decisions: { orderBy: { createdAt: 'asc' } },
      execution: true,
    },
  });
  if (opportunity === null) return null;

  const [latestAnalysis, duplicateOf, estimatedHumanHours] = await Promise.all([
    latestScoreWithAnalysis(db, opportunity.latestScoreId),
    duplicateOfInfo(db, opportunity.duplicateOfId),
    estimatedHumanHoursBeforeAccept(db, id),
  ]);

  return {
    opportunity: {
      ...opportunity,
      sourceCode: opportunity.source.code,
      contentChanged:
        opportunity.analyzedContentHash !== null &&
        opportunity.analyzedContentHash !== opportunity.contentHash,
    },
    latestAnalysis,
    analyses: opportunity.analyses,
    duplicateOf,
    decisions: opportunity.decisions,
    execution:
      opportunity.execution === null ? null : { ...opportunity.execution, estimatedHumanHours },
  };
}

async function latestScoreWithAnalysis(
  db: Db,
  latestScoreId: string | null,
): Promise<OpportunityDetail['latestAnalysis']> {
  if (latestScoreId === null) return null;
  const score = await db.score.findUnique({
    where: { id: latestScoreId },
    include: { analysis: true },
  });
  if (score === null) return null;
  const { analysis, ...scoreFields } = score;
  return { analysis, score: scoreFields };
}

async function duplicateOfInfo(
  db: Db,
  duplicateOfId: string | null,
): Promise<DuplicateOfInfo | null> {
  if (duplicateOfId === null) return null;
  const row = await db.opportunity.findUnique({
    where: { id: duplicateOfId },
    select: { id: true, title: true, source: { select: { code: true } } },
  });
  if (row === null) return null;
  return { id: row.id, title: row.title, sourceCode: row.source.code };
}

// 04 §8：hoursDeviation 的基准取"接单前最近一次 Score"的 humanHours
export async function estimatedHumanHoursBeforeAccept(
  db: Db,
  opportunityId: string,
): Promise<number | null> {
  const acceptDecision = await db.decision.findFirst({
    where: { opportunityId, toStatus: 'accepted' },
    orderBy: { createdAt: 'desc' },
  });
  if (acceptDecision === null) return null;
  const score = await db.score.findFirst({
    where: { analysis: { opportunityId }, createdAt: { lt: acceptDecision.createdAt } },
    orderBy: { createdAt: 'desc' },
  });
  if (score === null) return null;
  const economics = EconomicsSchema.safeParse(score.economics);
  return economics.success ? economics.data.humanHours : null;
}
