// 05-agent.md §6: call, extract, repair-retry loop.
import { createHash } from 'node:crypto';

import type { ZodError, ZodType } from 'zod';

import { AppError } from '../errors';

import { extractJson } from './json-extract';
import type { CompleteRequest, LlmClient, LlmCompleteResult } from './llm-client';
import type { LoadedSkill } from './skills-loader';

export const MAX_ATTEMPTS = 3;
const REPAIR_ISSUE_LIMIT = 10;
const PROMPT_HASH_LENGTH = 12;

export type RunMeta = {
  modelId: string;
  skillVersion: string;
  promptHash: string;
  userPrompt: string;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
};

export type AgentRun<T> =
  | { ok: true; result: T; meta: RunMeta }
  | {
      ok: false;
      errorCode: 'SCHEMA_INVALID' | 'OUTPUT_TRUNCATED';
      rawOutput: string;
      meta: RunMeta;
    };

export type RunStructuredInput<T> = {
  skill: LoadedSkill;
  schema: ZodType<T>;
  userPrompt: string;
  llm: LlmClient;
  maxOutputTokens: number;
  signal: AbortSignal;
};

export function promptHash(system: string): string {
  return createHash('sha256').update(system).digest('hex').slice(0, PROMPT_HASH_LENGTH);
}

function repairMessage(error: ZodError): string {
  const issues = error.issues
    .slice(0, REPAIR_ISSUE_LIMIT)
    .map((issue) => `- ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  return ['上一次输出不符合要求：', issues, '请只输出修正后的完整 ```json 代码块。'].join('\n');
}

export async function runStructured<T>(input: RunStructuredInput<T>): Promise<AgentRun<T>> {
  const messages: CompleteRequest['messages'] = [{ role: 'user', content: input.userPrompt }];
  const startedAt = Date.now();
  let attempts = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let costUsd = 0;
  let lastText = '';
  const meta = (): RunMeta =>
    buildMeta(input, {
      attempts,
      inputTokens,
      outputTokens,
      costUsd,
      durationMs: Date.now() - startedAt,
      userPrompt: input.userPrompt,
    });
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    attempts = attempt;
    const res = await completeWithWrap(input.llm, {
      system: input.skill.systemPrompt,
      messages,
      maxOutputTokens: input.maxOutputTokens,
      signal: input.signal,
    });
    inputTokens += res.usage.inputTokens;
    outputTokens += res.usage.outputTokens;
    costUsd += res.usage.costUsd;
    if (res.stopReason === 'error') {
      throw new AppError('LLM_UNAVAILABLE', 'LLM_UNAVAILABLE: LLM 调用失败', { retryable: true });
    }
    if (res.stopReason === 'aborted') {
      throw new AppError('LLM_TIMEOUT', 'LLM_TIMEOUT: LLM 调用超时或被中止', { retryable: true });
    }
    if (res.stopReason === 'length') {
      return failure('OUTPUT_TRUNCATED', res.text, meta());
    }
    const json = extractJson(res.text);
    const parsed = input.schema.safeParse(json);
    if (parsed.success) {
      return { ok: true, result: parsed.data, meta: meta() };
    }
    lastText = res.text;
    messages.push(
      { role: 'assistant', content: res.text },
      { role: 'user', content: repairMessage(parsed.error) },
    );
  }
  return failure('SCHEMA_INVALID', lastText, meta());
}

function completeWithWrap(llm: LlmClient, req: CompleteRequest): Promise<LlmCompleteResult> {
  return llm.complete(req).catch((err: unknown) => {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError('LLM_UNAVAILABLE', 'LLM_UNAVAILABLE: LLM 调用失败', {
      retryable: true,
      details: err instanceof Error ? err.message : String(err),
    });
  });
}

function failure(
  errorCode: 'SCHEMA_INVALID' | 'OUTPUT_TRUNCATED',
  rawOutput: string,
  meta: RunMeta,
): AgentRun<never> {
  return { ok: false, errorCode, rawOutput, meta };
}

function buildMeta(
  input: RunStructuredInput<unknown>,
  opts: {
    attempts: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    durationMs: number;
    userPrompt: string;
  },
): RunMeta {
  return {
    modelId: input.llm.modelId,
    skillVersion: input.skill.skillVersion,
    promptHash: promptHash(input.skill.systemPrompt),
    userPrompt: opts.userPrompt,
    attempts: opts.attempts,
    inputTokens: opts.inputTokens,
    outputTokens: opts.outputTokens,
    costUsd: opts.costUsd,
    durationMs: opts.durationMs,
  };
}
