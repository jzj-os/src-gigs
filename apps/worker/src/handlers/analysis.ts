import type { AnalysisPayload, Db, ScoutAgentService } from '@os/core';
import type { AnalysisContext } from '@os/core';
import type { createLogger } from '@os/core';
import {
  AppError,
  changeStatus,
  prefilter,
  readSettings,
  scoreAutomation,
  scoreDevelopment,
  startOfChinaDay,
} from '@os/core';
import type { AnalysisStatus, Category, Preference, ScoringPolicy, ScoreOutput } from '@os/shared';
import { AutomationAnalysisResultSchema, ProjectAnalysisResultSchema } from '@os/shared';

import { persistScore, type AnalyzableCategory } from './analysis-persist';
import {
  buildAnalysisContext,
  isFinalAttempt,
  runSkill,
  toPrefilterInput,
  type OpportunityWithSource,
} from './analysis-run';
import type { JobInfo } from './job-info';

// 03-domain.md §5.2：分析 handler 逐步骤。
// 1. 幂等读取 → 2. running → 3. 预算 → 4. 分类 → 5. 项目/自动化分析 → 6. 评分 → 7. 事务落库

const ANALYZABLE_STATUSES: readonly AnalysisStatus[] = ['queued', 'running'];

export interface AnalysisHandlerDeps {
  readonly db: Db;
  readonly log: ReturnType<typeof createLogger>;
  readonly agent: ScoutAgentService;
  /** LLM 模型标识，写入 analyses.model_id（FakeLlm 为 'fake-model'） */
  readonly modelId: string;
  /** config.llm.dailyBudgetUsd */
  readonly dailyBudgetUsd: number;
  readonly now?: () => Date;
}

export type AnalysisHandler = (payload: AnalysisPayload, job: JobInfo) => Promise<void>;

export function createAnalysisHandler(deps: AnalysisHandlerDeps): AnalysisHandler {
  return async (payload, job) => {
    const now = deps.now ?? (() => new Date());
    // 1. 幂等：queued/running 之外直接结束（running 说明上次尝试中断后被重试）
    const opportunity = await deps.db.opportunity.findUnique({
      where: { id: payload.opportunityId },
      include: { source: { select: { code: true } } },
    });
    if (opportunity === null || !ANALYZABLE_STATUSES.includes(opportunity.analysisStatus)) {
      deps.log.info({ opportunityId: payload.opportunityId }, 'analysis: 状态不可分析，幂等结束');
      return;
    }
    // 2. 置 running
    await deps.db.opportunity.update({
      where: { id: opportunity.id },
      data: { analysisStatus: 'running', analysisError: null },
    });
    try {
      await runAnalysis(deps, opportunity, payload, job, now);
    } catch (error) {
      await markFailure(deps, opportunity.id, error, job);
      throw error;
    }
  };
}

// ---------- 步骤 3-7 主体 ----------

async function runAnalysis(
  deps: AnalysisHandlerDeps,
  opportunity: OpportunityWithSource,
  payload: AnalysisPayload,
  job: JobInfo,
  now: () => Date,
): Promise<void> {
  // 3. 当日 LLM 成本 ≥ 预算 → 抛不可重试错误（handler 统一置 failed）
  const spentUsd = await todayLlmCostUsd(deps.db, now());
  if (spentUsd >= deps.dailyBudgetUsd) {
    throw new AppError('LLM_BUDGET_EXCEEDED', `当日 LLM 成本 ${spentUsd} 已达预算上限`, {
      retryable: false,
    });
  }

  const { preference, policy } = await readSettings(deps.db);
  const ctx = buildAnalysisContext(opportunity, preference, now());

  // 4. 确定分类（按优先级；needs_review / other 已在此收尾）
  const outcome = await resolveCategory(deps, opportunity, payload, preference, ctx, now);
  if (outcome.kind === 'needs_review') {
    await finishNeedsReview(deps.db, opportunity.id, outcome.errorCode);
    return;
  }
  if (outcome.kind === 'handled') {
    return;
  }

  // 5. 项目 / 自动化分析（ok=false → needs_review + 错误码）
  const run = await analyzeDetail(deps, opportunity, outcome.category, ctx);
  if (run.kind === 'invalid') {
    await finishNeedsReview(deps.db, opportunity.id, run.errorCode);
    return;
  }

  // 6. 评分 + 7. 单一事务落库
  await persistScore({
    db: deps.db,
    opportunity,
    analysisId: run.analysisId,
    category: outcome.category,
    categoryByUser: payload.forceCategory !== undefined,
    score: run.score,
    summary: run.summary,
    aiCoverage: run.aiCoverage,
    preference,
    policy,
  });
}

// ---------- 步骤 3：当日 LLM 成本（Asia/Shanghai 当日之和） ----------

async function todayLlmCostUsd(db: Db, now: Date): Promise<number> {
  const aggregate = await db.analysis.aggregate({
    _sum: { costUsd: true },
    where: { createdAt: { gte: startOfChinaDay(now) } },
  });
  return aggregate._sum.costUsd ?? 0;
}

// ---------- 步骤 4：分类优先级 ----------
// forceCategory → categoryByUser 沿用 → 预筛规则分类 → LLM 分类。

type CategoryOutcome =
  | { readonly kind: 'category'; readonly category: AnalyzableCategory }
  | { readonly kind: 'needs_review'; readonly errorCode: string | null }
  | { readonly kind: 'handled' };

async function resolveCategory(
  deps: AnalysisHandlerDeps,
  opportunity: OpportunityWithSource,
  payload: AnalysisPayload,
  preference: Preference,
  ctx: AnalysisContext,
  now: () => Date,
): Promise<CategoryOutcome> {
  const { ruleCategory } = prefilter(toPrefilterInput(opportunity), preference, now());
  let category: Category | null = null;
  if (payload.forceCategory !== undefined) {
    category = payload.forceCategory;
  } else if (opportunity.categoryByUser && opportunity.category !== 'unknown') {
    // 设计未覆盖：categoryByUser 且 category=other 时沿用该值，
    // 走与 LLM 分类 other 相同的收尾（done + latestRecommendation=no）
    category = opportunity.category;
  } else if (ruleCategory !== null) {
    category = ruleCategory;
  }

  if (category === 'other') {
    await finishOther(deps.db, opportunity.id, '预筛规则判定为非软件/非自动化类目');
    return { kind: 'handled' };
  }
  if (category !== null) {
    return { kind: 'category', category };
  }

  const run = await runSkill(
    deps,
    opportunity.id,
    'classification',
    'classify',
    deps.agent.classify,
    ctx,
  );
  if (run.kind === 'invalid') {
    return { kind: 'needs_review', errorCode: run.errorCode };
  }
  if (run.result.confidence < preference.classificationMinConfidence) {
    // 设计未覆盖：低置信度 needs_review 的 analysisError 未定义错误码，存空
    return { kind: 'needs_review', errorCode: null };
  }
  if (run.result.category === 'other') {
    await finishOther(deps.db, opportunity.id, run.result.reason);
    return { kind: 'handled' };
  }
  return { kind: 'category', category: run.result.category };
}

// 结论导向（用户需求 2026-12-01）：非软件需求自动淘汰到 rejected，
// LLM/规则的强理由写入决策记录与 prefilterReason（列表可见）
async function finishOther(
  db: Db,
  opportunityId: string,
  reason: string,
): Promise<void> {
  await db.opportunity.update({
    where: { id: opportunityId },
    data: {
      analysisStatus: 'done',
      category: 'other',
      latestRecommendation: 'no',
      analysisError: null,
      prefilterReason: `分类淘汰：${reason}`,
    },
  });
  const opportunity = await db.opportunity.findUniqueOrThrow({
    where: { id: opportunityId },
    select: { status: true },
  });
  if (opportunity.status === 'rejected') {
    return;
  }
  await changeStatus(
    { db, boss: null, actor: 'system', now: () => new Date() },
    opportunityId,
    'rejected',
    `非软件交付需求：${reason}`,
  );
}

// ---------- 步骤 5-6：详情分析 + 评分 ----------

type DetailOutcome =
  | {
      readonly kind: 'ok';
      readonly score: ScoreOutput;
      readonly summary: string;
      readonly analysisId: string;
      readonly aiCoverage: number | null;
    }
  | { readonly kind: 'invalid'; readonly errorCode: string };

async function analyzeDetail(
  deps: AnalysisHandlerDeps,
  opportunity: OpportunityWithSource,
  category: AnalyzableCategory,
  ctx: AnalysisContext,
): Promise<DetailOutcome> {
  const run =
    category === 'development'
      ? await runSkill(
          deps,
          opportunity.id,
          'project',
          'project-scout',
          deps.agent.analyzeProject,
          ctx,
        )
      : await runSkill(
          deps,
          opportunity.id,
          'automation',
          'automation-scout',
          deps.agent.analyzeAutomation,
          ctx,
        );
  if (run.kind === 'invalid') {
    return { kind: 'invalid', errorCode: run.errorCode };
  }
  const { preference, policy } = await readSettings(deps.db);
  const score = scoreDetail(opportunity, category, run.result, preference, policy);
  return {
    kind: 'ok',
    score,
    summary: run.result.summary,
    analysisId: run.analysisId,
    aiCoverage: 'aiCoverage' in run.result ? (run.result.aiCoverage as number) : null,
  };
}

function scoreDetail(
  opportunity: OpportunityWithSource,
  category: AnalyzableCategory,
  result: unknown,
  preference: Preference,
  policy: ScoringPolicy,
): ScoreOutput {
  // LLM 输出在 runStructured 已通过完整 schema 校验；评分前按结果子集再校验一次
  const input = {
    budget: { minCents: opportunity.budgetMinCents, maxCents: opportunity.budgetMaxCents },
    sourceCode: opportunity.source.code,
    preference,
    policy,
  } as const;
  return category === 'development'
    ? scoreDevelopment({ ...input, analysis: ProjectAnalysisResultSchema.parse(result) })
    : scoreAutomation({ ...input, analysis: AutomationAnalysisResultSchema.parse(result) });
}

// ---------- 失败收尾 ----------

async function finishNeedsReview(
  db: Db,
  opportunityId: string,
  errorCode: string | null,
): Promise<void> {
  await db.opportunity.update({
    where: { id: opportunityId },
    data: { analysisStatus: 'needs_review', analysisError: errorCode },
  });
}

// 可重试错误且还有重试次数 → 保持 running 交给 pg-boss；
// 最后一次重试失败（retryCount >= retryLimit）或不可重试 → failed。
async function markFailure(
  deps: AnalysisHandlerDeps,
  opportunityId: string,
  error: unknown,
  job: JobInfo,
): Promise<void> {
  const retryable = error instanceof AppError && error.retryable;
  if (retryable && !isFinalAttempt(job)) {
    deps.log.info(
      { opportunityId, retryCount: job.retryCount, retryLimit: job.retryLimit },
      'analysis: 可重试错误，等待 pg-boss 重试',
    );
    return;
  }
  const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
  await deps.db.opportunity.update({
    where: { id: opportunityId },
    data: { analysisStatus: 'failed', analysisError: code },
  });
}
