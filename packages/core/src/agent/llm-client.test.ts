import { describe, expect, it, vi } from 'vitest';

import { createPiLlmClient, type LlmConfig } from './llm-client';

const completeMock = vi.hoisted(() => vi.fn());

vi.mock('@mariozechner/pi-ai', () => ({ complete: completeMock }));

const CFG: LlmConfig = {
  api: 'openai-completions',
  provider: 'custom',
  baseUrl: 'https://api.example.com/v1',
  modelId: 'test-model',
  apiKey: 'sk-test',
  maxOutputTokens: 8000,
  timeoutMs: 120000,
  costInputPerMTok: 0.5,
  costOutputPerMTok: 2,
};

describe('createPiLlmClient', () => {
  it('缺少 baseUrl/modelId/apiKey 时抛 LLM_NOT_CONFIGURED', () => {
    for (const key of ['baseUrl', 'modelId', 'apiKey'] as const) {
      expect(() => createPiLlmClient({ ...CFG, [key]: null })).toThrowError(/LLM_NOT_CONFIGURED/);
    }
  });

  it('返回带 modelId 的客户端', () => {
    const client = createPiLlmClient(CFG);
    expect(client.modelId).toBe('test-model');
  });

  it('complete 拼接全部 text 块并映射 usage', async () => {
    completeMock.mockResolvedValueOnce(assistantMessage());
    const client = createPiLlmClient(CFG);
    const res = await client.complete({
      system: '系统提示',
      messages: [{ role: 'user', content: '你好' }],
      maxOutputTokens: 1000,
      signal: new AbortController().signal,
    });
    expect(res.text).toBe('第一段{"answer": 1}');
    expect(res.stopReason).toBe('stop');
    expect(res.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      costUsd: 0.00015,
    });
  });

  it('构造 Model 时填入 api/provider/baseUrl/cost 单价，调用时传 apiKey/signal/maxTokens/timeoutMs', async () => {
    completeMock.mockResolvedValueOnce(assistantMessage());
    const client = createPiLlmClient(CFG);
    const signal = new AbortController().signal;
    await client.complete({
      system: '系统提示',
      messages: [{ role: 'assistant', content: '上一轮' }],
      maxOutputTokens: 1234,
      signal,
    });
    const [model, context, options] = completeMock.mock.calls[0] ?? [];
    expect(model).toMatchObject({
      id: 'test-model',
      api: 'openai-completions',
      provider: 'custom',
      baseUrl: 'https://api.example.com/v1',
      reasoning: false,
      input: ['text'],
      cost: { input: 0.5, output: 2, cacheRead: 0, cacheWrite: 0 },
      maxTokens: 8000,
    });
    expect(context).toMatchObject({
      systemPrompt: '系统提示',
      messages: [
        {
          role: 'assistant',
          content: [{ type: 'text', text: '上一轮' }],
        },
      ],
    });
    expect(options).toMatchObject({
      apiKey: 'sk-test',
      signal,
      maxTokens: 1234,
      timeoutMs: 120000,
    });
  });

  it('pi-ai 返回 error/aborted 时 stopReason 原样透传', async () => {
    completeMock.mockResolvedValueOnce(
      assistantMessage({ stopReason: 'error', errorMessage: 'boom' }),
    );
    const client = createPiLlmClient(CFG);
    const res = await client.complete({
      system: 's',
      messages: [{ role: 'user', content: 'u' }],
      maxOutputTokens: 10,
      signal: new AbortController().signal,
    });
    expect(res.stopReason).toBe('error');
    expect(res.errorMessage).toBe('boom');
  });
});

function assistantMessage(overrides: Record<string, unknown> = {}) {
  return {
    content: [
      { type: 'text', text: '第一段' },
      { type: 'thinking', text: '内部推理' },
      { type: 'text', text: '{"answer": 1}' },
    ],
    stopReason: 'stop',
    errorMessage: undefined,
    usage: {
      input: 100,
      output: 50,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 150,
      cost: { input: 0.00005, output: 0.0001, cacheRead: 0, cacheWrite: 0, total: 0.00015 },
    },
    ...overrides,
  };
}
