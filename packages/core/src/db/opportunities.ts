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
  readonly recommendation?: readonly string[];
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
  readonly tags: string[];
  readonly latestAiCoverage: number | null;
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
  tags: string[];
  latest_ai_coverage: number | null;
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
  if (query.recommendation !== undefined && query.recommendation.length > 0) {
    const values = query.recommendation.map((value) => Prisma.sql`${value}`);
    conditions.push(Prisma.sql`o.latest_recommendation::text IN (${Prisma.join(values)})`);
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
    tags: row.tags,
    latestAiCoverage: row.latest_ai_coverage,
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
      o.created_at, o.tags, o.latest_ai_coverage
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

/** 仅查状态，供路由守卫使用（如 PUT /:id/execution 的 409 判断） */
export async function getOpportunityStatus(db: Db, id: string): Promise<OpportunityStatus | null> {
  const row = await db.opportunity.findUnique({ where: { id }, select: { status: true } });
  return row?.status ?? null;
}

// 来源漏斗统计（用户需求 2026-12-03）：原始抓到（total）、AI 筛完保留
// （kept = new/following/watching/accepted）、淘汰（rejected）。
// expired/completed 不计入 kept 也不计入 rejected（平台下线等自然消耗）。
export interface OpportunityFunnelStats {
  readonly total: number;
  readonly kept: number;
  readonly rejected: number;
}

export async function opportunityFunnelStats(
  db: Db,
  sourceCode: string | null,
): Promise<OpportunityFunnelStats> {
  const sourceFilter =
    sourceCode === null ? Prisma.empty : Prisma.sql` AND s.code = ${sourceCode}`;
  const rows = await db.$queryRaw<Array<{ status: string; count: bigint }>>`
    SELECT o.status::text AS status, count(*) AS count
    FROM opportunities o
    JOIN sources s ON s.id = o.source_id
    WHERE 1=1${sourceFilter}
    GROUP BY o.status
  `;
  let total = 0;
  let kept = 0;
  let rejected = 0;
  for (const row of rows) {
    const count = Number(row.count);
    total += count;
    if (row.status === 'rejected') rejected += count;
    else if (row.status === 'new' || row.status === 'following' || row.status === 'watching' || row.status === 'accepted') {
      kept += count;
    }
  }
  return { total, kept, rejected };
}
