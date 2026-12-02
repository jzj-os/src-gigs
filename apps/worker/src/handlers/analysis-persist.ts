import type { Db, Opportunity, Prisma } from '@os/core';
import { appendEvent } from '@os/core';
import type { Category, Preference, ScoringPolicy, ScoreOutput } from '@os/shared';

// 03 §5.2 步骤 7：单一事务插入 Score、更新商机冗余列、写 analyzed 事件；
// 分数达到阈值且从未发过 qualified（按 outbox 同 eventType+entityId 查询）时写 qualified 事件。

export type AnalyzableCategory = Exclude<Category, 'other' | 'unknown'>;

// 03 §6：事件 data 中 summary 截断到 200 字
const EVENT_SUMMARY_MAX_LENGTH = 200;

export interface PersistScoreInput {
  readonly db: Db;
  readonly opportunity: Opportunity;
  readonly analysisId: string;
  readonly category: AnalyzableCategory;
  /** forceCategory 时为 true，写入商机的 categoryByUser */
  readonly categoryByUser: boolean;
  readonly score: ScoreOutput;
  readonly summary: string;
  /** AI 覆盖率 0-1（development 分析才有，automation 恒为 null） */
  readonly aiCoverage: number | null;
  readonly preference: Preference;
  readonly policy: ScoringPolicy;
}

export async function persistScore(input: PersistScoreInput): Promise<void> {
  const { db, opportunity, score } = input;
  const eventData = {
    opportunityId: opportunity.id,
    category: input.category,
    score: score.totalScore,
    recommendation: score.recommendation,
    hourlyCents: score.economics.hourlyNetCents,
    summary: input.summary.slice(0, EVENT_SUMMARY_MAX_LENGTH),
  };
  await db.$transaction(async (tx) => {
    const scoreRow = await tx.score.create({
      data: {
        analysisId: input.analysisId,
        totalScore: score.totalScore,
        confidence: score.confidence,
        recommendation: score.recommendation,
        breakdown: score.breakdown,
        economics: score.economics,
        inputSnapshot: { preference: input.preference, policy: input.policy },
        scoringVersion: score.scoringVersion,
      },
      select: { id: true },
    });
    await tx.opportunity.update({
      where: { id: opportunity.id },
      data: {
        category: input.category,
        ...(input.categoryByUser ? { categoryByUser: true } : {}),
        analysisStatus: 'done',
        analysisError: null,
        latestScoreId: scoreRow.id,
        latestScore: score.totalScore,
        latestRecommendation: score.recommendation,
        latestHourlyCents: score.economics.hourlyNetCents,
        latestAiCoverage:
          input.aiCoverage === null ? null : Math.round(input.aiCoverage * 100),
        analyzedContentHash: opportunity.contentHash,
      },
    });
    await appendEvent(tx, 'opportunity.analyzed', opportunity.id, eventData);
    // "最多一次"：查询 outbox 中同 eventType+entityId（03 §6）
    if (
      score.totalScore >= input.preference.qualifiedThreshold &&
      !(await hasEvent(tx, 'opportunity.qualified', opportunity.id))
    ) {
      await appendEvent(tx, 'opportunity.qualified', opportunity.id, eventData);
    }
  });
}

async function hasEvent(
  tx: Prisma.TransactionClient,
  eventType: string,
  entityId: string,
): Promise<boolean> {
  const found = await tx.outboxEvent.findFirst({
    where: { eventType, entityId },
    select: { id: true },
  });
  return found !== null;
}
