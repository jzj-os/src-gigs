import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createFakeLlm } from './testing/fake-llm';
import { promptHash, runStructured } from './run-structured';

const SCHEMA = z.object({ answer: z.number() });

const SKILL = {
  name: 'project-scout',
  version: '1.0.0',
  skillVersion: 'project-scout@1.0.0',
  systemPrompt: '系统提示词 project-scout',
};

const VALID_JSON = '{"answer": 1}';
const INVALID_JSON = '{"answer": "not a number"}';

// 字段数超过修复消息的 issue 上限（10），用于验证截取
const BIG_SCHEMA = z.object({
  f1: z.string(),
  f2: z.string(),
  f3: z.string(),
  f4: z.string(),
  f5: z.string(),
  f6: z.string(),
  f7: z.string(),
  f8: z.string(),
  f9: z.string(),
  f10: z.string(),
  f11: z.string(),
  f12: z.string(),
});
const BIG_VALID_JSON = JSON.stringify(
  Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, 'v'])),
);

function baseOpts(llm: ReturnType<typeof createFakeLlm>) {
  return {
    skill: SKILL,
    schema: SCHEMA,
    userPrompt: '用户提示词',
    llm,
    maxOutputTokens: 8000,
    signal: new AbortController().signal,
  };
}

describe('runStructured', () => {
  it('首次非法第二次合法 → ok 且 attempts=2，usage 累加两次', async () => {
    const llm = createFakeLlm({
      'project-scout': [INVALID_JSON, VALID_JSON],
    });
    const res = await runStructured(baseOpts(llm));
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error('unreachable');
    expect(res.result).toEqual({ answer: 1 });
    expect(res.meta.attempts).toBe(2);
    expect(res.meta.inputTokens).toBe(20);
    expect(res.meta.outputTokens).toBe(10);
    expect(res.meta.costUsd).toBeCloseTo(0.02);
    expect(res.meta.skillVersion).toBe('project-scout@1.0.0');
    expect(res.meta.promptHash).toMatch(/^[0-9a-f]{12}$/);
    expect(res.meta.userPrompt).toBe('用户提示词');
  });

  it('修复重试把上一轮输出与 zod issue 追加为 assistant+user 消息', async () => {
    const llm = createFakeLlm({ 'project-scout': [INVALID_JSON, VALID_JSON] });
    await runStructured(baseOpts(llm));
    expect(llm.calls).toHaveLength(2);
    const secondCallMessages = llm.calls[1]?.messages ?? [];
    expect(secondCallMessages).toHaveLength(3);
    expect(secondCallMessages[0]).toEqual({ role: 'user', content: '用户提示词' });
    expect(secondCallMessages[1]).toEqual({ role: 'assistant', content: INVALID_JSON });
    expect(secondCallMessages[2]?.role).toBe('user');
    expect(secondCallMessages[2]?.content).toContain('上一次输出不符合要求');
    expect(secondCallMessages[2]?.content).toContain('answer');
    expect(secondCallMessages[2]?.content).toContain('```json');
  });

  it('三次非法 → SCHEMA_INVALID，rawOutput 为最后一次输出，attempts=3', async () => {
    const llm = createFakeLlm({
      'project-scout': [INVALID_JSON, INVALID_JSON, INVALID_JSON],
    });
    const res = await runStructured(baseOpts(llm));
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error('unreachable');
    expect(res.errorCode).toBe('SCHEMA_INVALID');
    expect(res.rawOutput).toBe(INVALID_JSON);
    expect(res.meta.attempts).toBe(3);
    expect(llm.calls).toHaveLength(3);
  });

  it('修复消息最多包含前 10 条 zod issue', async () => {
    const llm = createFakeLlm({ 'project-scout': ['{}', BIG_VALID_JSON] });
    const res = await runStructured({ ...baseOpts(llm), schema: BIG_SCHEMA });
    expect(res.ok).toBe(true);
    const repair = llm.calls[1]?.messages[2]?.content ?? '';
    const issueLines = repair.split('\n').filter((line) => line.startsWith('- '));
    expect(issueLines).toHaveLength(10);
  });

  it('stopReason=length → OUTPUT_TRUNCATED，不重试', async () => {
    const llm = createFakeLlm({
      'project-scout': [{ text: '被截断', stopReason: 'length' }],
    });
    const res = await runStructured(baseOpts(llm));
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error('unreachable');
    expect(res.errorCode).toBe('OUTPUT_TRUNCATED');
    expect(res.rawOutput).toBe('被截断');
    expect(res.meta.attempts).toBe(1);
    expect(llm.calls).toHaveLength(1);
  });

  it('stopReason=error → 抛 LLM_UNAVAILABLE 且 retryable', async () => {
    const llm = createFakeLlm({
      'project-scout': [{ text: '', stopReason: 'error', errorMessage: '服务不可用' }],
    });
    await expect(runStructured(baseOpts(llm))).rejects.toMatchObject({
      code: 'LLM_UNAVAILABLE',
      retryable: true,
    });
  });

  it('stopReason=aborted → 抛 LLM_TIMEOUT 且 retryable', async () => {
    const llm = createFakeLlm({
      'project-scout': [{ text: '', stopReason: 'aborted' }],
    });
    await expect(runStructured(baseOpts(llm))).rejects.toMatchObject({
      code: 'LLM_TIMEOUT',
      retryable: true,
    });
  });

  it('llm.complete 抛出的网络异常包装为 LLM_UNAVAILABLE', async () => {
    const llm = createFakeLlm({
      'project-scout': [{ networkError: 'ECONNREFUSED' }],
    });
    await expect(runStructured(baseOpts(llm))).rejects.toMatchObject({
      code: 'LLM_UNAVAILABLE',
      retryable: true,
    });
  });

  it('system 不含任何 skill 名时报 LLM_UNAVAILABLE，details 说明未配置脚本', async () => {
    const llm = createFakeLlm({});
    const opts = {
      ...baseOpts(llm),
      skill: { ...SKILL, name: 'no-skill', systemPrompt: '系统提示词' },
    };
    await expect(runStructured(opts)).rejects.toMatchObject({
      code: 'LLM_UNAVAILABLE',
      details: expect.stringMatching(/scripted/i),
    });
  });
});

describe('promptHash', () => {
  it('与 RunMeta.promptHash 使用同一算法（sha256 前 12 位）', async () => {
    const llm = createFakeLlm({ 'project-scout': [VALID_JSON] });
    const opts = baseOpts(llm);
    const res = await runStructured(opts);
    expect(res.ok).toBe(true);
    expect(promptHash(SKILL.systemPrompt)).toBe(res.ok ? res.meta.promptHash : '');
    expect(promptHash('abc')).toMatch(/^[0-9a-f]{12}$/);
  });
});
