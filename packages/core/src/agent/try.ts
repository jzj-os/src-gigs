// 05-agent.md: `pnpm try` entry. Manual verification only, not run in CI.
import process from 'node:process';

import type { ProjectAnalysis } from '@os/shared';

import { loadConfig } from '../config';
import { AppError } from '../errors';
import { createLogger } from '../logger';
import { createScoutAgent } from './index';
import { createPiLlmClient } from './llm-client';
import type { AgentRun, RunMeta } from './run-structured';

const logger = createLogger('agent.try', { level: 'info' });

const RAW_OUTPUT_LIMIT = 2000;

function unwrap<T>(run: AgentRun<T>): { result: T; meta: RunMeta } {
  if (!run.ok) {
    throw new AppError(run.errorCode, `try failed: ${run.errorCode}`, {
      details: run.rawOutput.slice(0, RAW_OUTPUT_LIMIT),
    });
  }
  return { result: run.result, meta: run.meta };
}

function buildClient(cfg: ReturnType<typeof loadConfig>) {
  const llm = cfg.llm;
  return createPiLlmClient({
    api: llm.api,
    provider: llm.provider,
    baseUrl: llm.baseUrl,
    modelId: llm.modelId,
    apiKey: llm.apiKey,
    maxOutputTokens: llm.maxOutputTokens,
    timeoutMs: llm.timeoutMs,
    costInputPerMTok: llm.costInputPerMTok,
    costOutputPerMTok: llm.costOutputPerMTok,
  });
}

function buildContext(text: string) {
  const now = new Date().toISOString();
  return {
    opportunity: {
      title: text.slice(0, 80),
      description: text,
      sourceCode: 'manual',
      budgetText: null,
      budgetMinCents: null,
      budgetMaxCents: null,
      durationDays: null,
      deadlineAt: null,
      publishedAt: null,
      tags: [],
      detailText: null,
    },
    preference: { skills: { strong: [], familiar: [], avoid: [] }, tools: [], profileText: '' },
    now,
    signal: new AbortController().signal,
  };
}

async function main(): Promise<void> {
  const text = process.argv.slice(2).join(' ').trim();
  if (text === '') {
    logger.error('用法：pnpm try "<需求文本>"');
    process.exitCode = 1;
    return;
  }
  const cfg = loadConfig(process.env);
  const agent = createScoutAgent({
    llm: buildClient(cfg),
    maxOutputTokens: cfg.llm.maxOutputTokens,
  });
  const run = await agent.analyzeProject(buildContext(text));
  const { result, meta } = unwrap(run);
  logger.info({ meta, analysis: result as ProjectAnalysis }, 'project analysis done');
}

main().catch((err: unknown) => {
  logger.error({ err }, 'try failed');
  process.exitCode = 1;
});
