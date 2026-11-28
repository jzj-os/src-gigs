import { EconomicsSchema } from '@os/shared';

import { Prisma } from '../generated/client';
import type { Category, OpportunityStatus, AnalysisStatus } from '../generated/enums';
import type { Db } from './client';

// 07-api.md §3.1：商机列表与详情的数据库查询（路由不直接写 Prisma 查询）

export type OpportunitySortOrder = 'priority' | 'score' | 'published' | 'deadline';

export interface ListOpportunitiesQuery {
  readonly q?: string;
  readonly source?: readonly string[];
  readonly category?: readonly Category[];
  readonly status: readonly OpportunityStatus[];
  readonly analysisStatus?: readonly AnalysisStatus[];
  readonly scoreMin?: number;
  readonly includeExcluded: boolean;
  readonly sort: OpportunitySortOrder;
  readonly page: number;
  readonly pageSize: number;
}

export interface OpportunityListItem {
  readonly id: string;
  readonly title: string;
  readonly sourceCode: string;
  readonly sourceUrl: string | null;
  readonly category: Category;
  readonly status: OpportunityStatus;
  readonly analysisStatus: AnalysisStatus;
  readonly budgetMinCents: number | null;
  readonly budgetMaxCents: number | null;
  readonly budgetText: string | null;
  readonly publishedAt: Date | null;
  readonly deadlineAt: Date | null;
  readonly latestScore: number | null;
  readonly latestRecommendation: string | null;
  readonly latestHourlyCents: number | null;
  readonly prefilterReason: string | null;
  readonly contentChanged: boolean;
  readonly createdAt: Date;
}

interface RawListItem {
  id: string;
  title: string;
  source_code: string;
  source_url: string | null;
  category: string;
  status: string;
  analysis_status: string;
  budget_min_cents: number | null;
  budget_max_cents: number | null;
  budget_text: string | null;
  published_at: Date | null;
  deadline_at: Date | null;
  latest_score: number | null;
  latest_recommendation: string | null;
  latest_hourly_cents: number | null;
  prefilter_reason: string | null;
  content_changed: boolean;
  created_at: Date;
}

// priority 排序：strong_yes > yes > maybe > 未分析 > no（07 §3.1）
const PRIORITY_CASE = Prisma.sql`CASE o.latest_recommendation::text
  WHEN 'strong_yes' THEN 0
  WHEN 'yes' THEN 1
  WHEN 'maybe' THEN 2
  WHEN 'no' THEN 4
  ELSE 3
END ASC`;

const ORDER_BY: Record<OpportunitySortOrder, Prisma.Sql> = {
  priority: Prisma.sql`${PRIORITY_CASE}, o.latest_score DESC NULLS LAST, o.published_at DESC NULLS LAST, o.id ASC`,
  score: Prisma.sql`o.latest_score DESC NULLS LAST, o.published_at DESC NULLS LAST, o.id ASC`,
  published: Prisma.sql`o.published_at DESC NULLS LAST, o.id ASC`,
  deadline: Prisma.sql`o.deadline_at ASC NULLS LAST, o.id ASC`,
};

function whereConditions(query: ListOpportunitiesQuery): Prisma.Sql[] {
  const conditions: Prisma.Sql[] = [Prisma.raw('TRUE')];
  if (query.q !== undefined && query.q !== '') {
    const pattern = `%${query.q}%`;
    conditions.push(Prisma.sql`(o.title ILIKE ${pattern} OR o.description ILIKE ${pattern})`);
  }
  if (query.source !== undefined && query.source.length > 0) {
    const codes = query.source.map((code) => Prisma.sql`${code}`);
    conditions.push(Prisma.sql`s.code IN (${Prisma.join(codes)})`);
  }
  if (query.category !== undefined && query.category.length > 0) {
    const values = query.category.map((value) => Prisma.sql`${value}`);
    conditions.push(Prisma.sql`o.category::text IN (${Prisma.join(values)})`);
  }
  if (query.status.length > 0) {
    const values = query.status.map((value) => Prisma.sql`${value}`);
    conditions.push(Prisma.sql`o.status::text IN (${Prisma.join(values)})`);
  }
  if (query.analysisStatus !== undefined && query.analysisStatus.length > 0) {
    const values = query.analysisStatus.map((value) => Prisma.sql`${value}`);
    conditions.push(Prisma.sql`o.analysis_status::text IN (${Prisma.join(values)})`);
  }
  if (query.scoreMin !== undefined) {
    conditions.push(Prisma.sql`o.latest_score >= ${query.scoreMin}`);
  }
  if (!query.includeExcluded) {
    // 隐藏预筛排除和跨来源重复的（03 §3.3：重复会同时写 duplicate_of_id 与 prefilterReason）
    conditions.push(Prisma.sql`o.prefilter_reason IS NULL AND o.duplicate_of_id IS NULL`);
  }
  return conditions;
}

function toListItem(row: RawListItem): OpportunityListItem {
  return {
    id: row.id,
    title: row.title,
    sourceCode: row.source_code,
    sourceUrl: row.source_url,
    category: row.category as Category,
    status: row.status as OpportunityStatus,
    analysisStatus: row.analysis_status as AnalysisStatus,
    budgetMinCents: row.budget_min_cents,
    budgetMaxCents: row.budget_max_cents,
    budgetText: row.budget_text,
    publishedAt: row.published_at,
    deadlineAt: row.deadline_at,
    latestScore: row.latest_score,
    latestRecommendation: row.latest_recommendation,
    latestHourlyCents: row.latest_hourly_cents,
    prefilterReason: row.prefilter_reason,
    contentChanged: row.content_changed,
    createdAt: row.created_at,
  };
}

export interface OpportunityListResult {
  readonly items: readonly OpportunityListItem[];
  readonly total: number;
}

export async function listOpportunities(
  db: Db,
  query: ListOpportunitiesQuery,
): Promise<OpportunityListResult> {
  const where = Prisma.join(whereConditions(query), ' AND ');
  const offset = (query.page - 1) * query.pageSize;
  const rows = await db.$queryRaw<RawListItem[]>`
    SELECT o.id, o.title, s.code AS source_code, o.source_url,
      o.category::text AS category, o.status::text AS status,
      o.analysis_status::text AS analysis_status,
      o.budget_min_cents, o.budget_max_cents, o.budget_text,
      o.published_at, o.deadline_at, o.latest_score,
      o.latest_recommendation::text AS latest_recommendation,
      o.latest_hourly_cents, o.prefilter_reason,
      (o.analyzed_content_hash IS NOT NULL AND o.analyzed_content_hash <> o.content_hash) AS content_changed,
      o.created_at
    FROM opportunities o
    JOIN sources s ON s.id = o.source_id
    WHERE ${where}
    ORDER BY ${ORDER_BY[query.sort]}
    LIMIT ${query.pageSize} OFFSET ${offset}
  `;
  const totalRows = await db.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*) AS count
    FROM opportunities o
    JOIN sources s ON s.id = o.source_id
    WHERE ${where}
  `;
  const first = totalRows[0];
  return { items: rows.map(toListItem), total: first === undefined ? 0 : Number(first.count) };
}

// ───────────── 详情（07 §3.1） ─────────────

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
      opportunity.execution === null
        ? null
        : { ...opportunity.execution, estimatedHumanHours },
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

async function duplicateOfInfo(db: Db, duplicateOfId: string | null): Promise<DuplicateOfInfo | null> {
  if (duplicateOfId === null) return null;
  const row = await db.opportunity.findUnique({
    where: { id: duplicateOfId },
    select: { id: true, title: true, source: { select: { code: true } } },
  });
  if (row === null) return null;
  return { id: row.id, title: row.title, sourceCode: row.source.code };
}

// 04 §8：hoursDeviation 的基准取"接单前最近一次 Score"的 humanHours
async function estimatedHumanHoursBeforeAccept(db: Db, opportunityId: string): Promise<number | null> {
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

/** 仅查状态，供路由守卫使用（如 PUT /:id/execution 的 409 判断） */
export async function getOpportunityStatus(
  db: Db,
  id: string,
): Promise<OpportunityStatus | null> {
  const row = await db.opportunity.findUnique({ where: { id }, select: { status: true } });
  return row?.status ?? null;
}
