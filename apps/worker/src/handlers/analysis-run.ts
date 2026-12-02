import type {
  AnalysisContext,
  Db,
  LoadedSkill,
  Opportunity,
  RunMeta,
  ScoutAgentService,
  SkillId,
} from '@os/core';
import type { AgentRun, Prisma } from '@os/core';
import { AppError, buildUserPrompt, promptHash } from '@os/core';
import type { NormalizedOpportunity, Preference } from '@os/shared';

import type { JobInfo } from './job-info';

// 03 §5.2 的 LLM 调用落库约定：每次调用先插一行 analyses(running)，
// 结束后更新状态（schema 失败存 rawOutput）；可重试错误标记行失败后原样抛出。

type AnalysisTypeLiteral = 'classification' | 'project' | 'automation';

export type SkillRunOutcome<T> =
  | { readonly kind: 'ok'; readonly result: T; readonly analysisId: string; readonly meta: RunMeta }
  | { readonly kind: 'invalid'; readonly errorCode: string; readonly analysisId: string };

export interface SkillRunDeps {
  readonly db: Db;
  readonly agent: ScoutAgentService;
  readonly modelId: string;
}

export async function runSkill<T>(
  deps: SkillRunDeps,
  opportunityId: string,
  type: AnalysisTypeLiteral,
  skillId: SkillId,
  fn: (ctx: AnalysisContext) => Promise<AgentRun<T>>,
  ctx: AnalysisContext,
): Promise<SkillRunOutcome<T>> {
  const skill: LoadedSkill = deps.agent.loadSkill(skillId);
  // 与 agent 内部使用同一纯函数 buildUserPrompt，输出逐字一致
  const userPrompt = buildUserPrompt(ctx);
  const row = await deps.db.analysis.create({
    data: {
      opportunityId,
      type,
      status: 'running',
      userPrompt,
      modelId: deps.modelId,
      skillVersion: skill.skillVersion,
      promptHash: promptHash(skill.systemPrompt),
    },
    select: { id: true },
  });
  try {
    const run = await fn(ctx);
    if (run.ok) {
      await finishRun(deps.db, row.id, 'succeeded', run.meta, { result: run.result });
      return { kind: 'ok', result: run.result, analysisId: row.id, meta: run.meta };
    }
    await finishRun(deps.db, row.id, 'failed', run.meta, {
      errorCode: run.errorCode,
      rawOutput: run.rawOutput,
    });
    return { kind: 'invalid', errorCode: run.errorCode, analysisId: row.id };
  } catch (error) {
    const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof Error ? error.message : String(error);
    await deps.db.analysis.update({
      where: { id: row.id },
      data: { status: 'failed', errorCode: code, errorMessage: message },
    });
    throw error;
  }
}

type FinishData = { result: unknown } | { errorCode: string; rawOutput: string };

async function finishRun(
  db: Db,
  analysisId: string,
  status: 'succeeded' | 'failed',
  meta: RunMeta,
  data: FinishData,
): Promise<void> {
  await db.analysis.update({
    where: { id: analysisId },
    data: {
      status,
      attempts: meta.attempts,
      inputTokens: meta.inputTokens,
      outputTokens: meta.outputTokens,
      costUsd: meta.costUsd,
      durationMs: meta.durationMs,
      ...(data as Prisma.AnalysisUncheckedUpdateInput),
    },
  });
}

// 最后一次重试失败（retryCount >= retryLimit）判定（03 §5.2）
export function isFinalAttempt(job: JobInfo): boolean {
  return job.retryCount >= job.retryLimit;
}

// ---------- 分析上下文（05-agent.md §3） ----------

export type OpportunityWithSource = Opportunity & { source: { code: string } };

// opportunities 表不持久化 sourceClosed（设计未覆盖），分析预筛按未关闭处理
export function toPrefilterInput(opportunity: OpportunityWithSource): NormalizedOpportunity {
  return {
    externalId: opportunity.sourceExternalId,
    sourceUrl: opportunity.sourceUrl,
    title: opportunity.title,
    description: opportunity.description,
    detailText: opportunity.detailText,
    budgetMinCents: opportunity.budgetMinCents,
    budgetMaxCents: opportunity.budgetMaxCents,
    budgetText: opportunity.budgetText,
    durationDays: opportunity.durationDays,
    publishedAt: opportunity.publishedAt,
    deadlineAt: opportunity.deadlineAt,
    tags: opportunity.tags,
    sourceClosed: false,
  };
}

// 05-agent.md §3：detailText 截断到 12000 字
const DETAIL_TEXT_MAX_LENGTH = 12000;

export function buildAnalysisContext(
  opportunity: OpportunityWithSource,
  preference: Preference,
  now: Date,
): AnalysisContext {
  return {
    opportunity: {
      title: opportunity.title,
      description: opportunity.description,
      sourceCode: opportunity.source.code,
      budgetText: opportunity.budgetText,
      budgetMinCents: opportunity.budgetMinCents,
      budgetMaxCents: opportunity.budgetMaxCents,
      durationDays: opportunity.durationDays,
      deadlineAt: opportunity.deadlineAt?.toISOString() ?? null,
      publishedAt: opportunity.publishedAt?.toISOString() ?? null,
      tags: opportunity.tags,
      detailText:
        opportunity.detailText === null
          ? null
          : opportunity.detailText.slice(0, DETAIL_TEXT_MAX_LENGTH),
    },
    preference: {
      skills: preference.skills,
      tools: preference.tools,
      profileText: preference.profileText,
    },
    now: now.toISOString(),
    signal: new AbortController().signal,
  };
}
