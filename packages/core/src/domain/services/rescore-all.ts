// 03-domain.md §5.3：rescore_all —— 对每个有 latestScoreId 的商机，
// 用该 Score 对应的 Analysis 结果按当前设置重算并插入新 Score，更新冗余列，不发 qualified 事件。

import type { Db } from '../../db/client';
import { readSettings } from '../settings';
import { scoreAutomation, scoreDevelopment } from '../../scoring';
import {
  AutomationAnalysisResultSchema,
  ProjectAnalysisResultSchema,
  type ScoringPolicy,
  type Category,
} from '@os/shared';

export async function rescoreAllScores(db: Db): Promise<number> {
  const opportunities = await db.opportunity.findMany({
    where: { latestScoreId: { not: null }, category: { in: ['development', 'automation'] } },
    select: {
      id: true,
      category: true,
      budgetMinCents: true,
      budgetMaxCents: true,
      latestScoreId: true,
      source: { select: { code: true } },
    },
  });
  if (opportunities.length === 0) {
    return 0;
  }
  const { preference, policy } = await readSettings(db);
  let count = 0;
  for (const opportunity of opportunities) {
    const updated = await rescoreOne(db, opportunity, preference, policy);
    if (updated) {
      count += 1;
    }
  }
  return count;
}

async function rescoreOne(
  db: Db,
  opportunity: {
    id: string;
    category: Category;
    budgetMinCents: number | null;
    budgetMaxCents: number | null;
    latestScoreId: string | null;
    source: { code: string };
  },
  preference: Awaited<ReturnType<typeof readSettings>>['preference'],
  policy: ScoringPolicy,
): Promise<boolean> {
  const latestScoreId = opportunity.latestScoreId;
  const isDevelopment = opportunity.category === 'development';
  if (latestScoreId === null || (opportunity.category !== 'development' && opportunity.category !== 'automation')) {
    return false;
  }
  const analysis = await db.analysis.findFirst({
    where: { scores: { some: { id: latestScoreId } } },
    select: { id: true, type: true, result: true },
  });
  if (analysis === null || analysis.result === null) {
    return false;
  }
  const score =
    isDevelopment
      ? scoreDevelopment({
          analysis: ProjectAnalysisResultSchema.parse(analysis.result),
          budget: { minCents: opportunity.budgetMinCents, maxCents: opportunity.budgetMaxCents },
          sourceCode: opportunity.source.code,
          preference,
          policy,
        })
      : scoreAutomation({
          analysis: AutomationAnalysisResultSchema.parse(analysis.result),
          budget: { minCents: opportunity.budgetMinCents, maxCents: opportunity.budgetMaxCents },
          sourceCode: opportunity.source.code,
          preference,
          policy,
        });
  await db.$transaction(async (tx) => {
    const scoreRow = await tx.score.create({
      data: {
        analysisId: analysis.id,
        totalScore: score.totalScore,
        confidence: score.confidence,
        recommendation: score.recommendation,
        breakdown: score.breakdown,
        economics: score.economics,
        inputSnapshot: { preference, policy },
        scoringVersion: score.scoringVersion,
      },
      select: { id: true },
    });
    await tx.opportunity.update({
      where: { id: opportunity.id },
      data: {
        latestScoreId: scoreRow.id,
        latestScore: score.totalScore,
        latestRecommendation: score.recommendation,
        latestHourlyCents: score.economics.hourlyNetCents,
      },
    });
  });
  return true;
}
