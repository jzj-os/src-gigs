// 05-agent.md §3/§7: isolate pi-ai. This file is the only one importing pi-ai.
import { complete, type Model } from '@mariozechner/pi-ai';

import { AppError } from '../errors';

// Mirrors AppConfig.llm (packages/core/src/config.ts)
export type LlmConfig = {
  api: string;
  provider: string;
  baseUrl: string | null;
  modelId: string | null;
  maxOutputTokens: number;
  timeoutMs: number;
  costInputPerMTok: number;
  costOutputPerMTok: number;
};

export type CompleteRequest = {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  maxOutputTokens: number;
  signal: AbortSignal;
};

export type LlmCompleteResult = {
  text: string;
  stopReason: 'stop' | 'length' | 'error' | 'aborted' | 'toolUse';
  errorMessage?: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
  };
};

export interface LlmClient {
  readonly modelId: string;
  complete(req: CompleteRequest): Promise<LlmCompleteResult>;
}

// 设计未覆盖：pi-ai 的 Model.contextWindow 为必填字段。
// 单轮调用不依赖它，取常见大窗口常量。
const DEFAULT_CONTEXT_WINDOW = 200000;

function isConfigured(cfg: LlmConfig): cfg is LlmConfig & {
  baseUrl: string;
  modelId: string;
  apiKey: string;
} {
  return cfg.baseUrl !== null && cfg.modelId !== null && cfg.apiKey !== null;
}

export function createPiLlmClient(cfg: LlmConfig): LlmClient {
  if (!isConfigured(cfg)) {
    throw new AppError(
      'LLM_NOT_CONFIGURED',
      'LLM_NOT_CONFIGURED: LLM_BASE_URL / LLM_MODEL_ID / LLM_API_KEY 未配置',
    );
  }
  const model: Model<string> = {
    id: cfg.modelId,
    name: cfg.modelId,
    api: cfg.api,
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    reasoning: false,
    input: ['text'],
    cost: {
      input: cfg.costInputPerMTok,
      output: cfg.costOutputPerMTok,
      cacheRead: 0,
      cacheWrite: 0,
    },
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxTokens: cfg.maxOutputTokens,
  };
  return {
    modelId: cfg.modelId,
    async complete(req) {
      const message = await complete(
        model,
        {
          systemPrompt: req.system,
          messages: req.messages.map((m) => ({
            role: m.role,
            content: m.content,
            timestamp: Date.now(),
          })),
        },
        {
          apiKey: cfg.apiKey ?? undefined,
          signal: req.signal,
          maxTokens: req.maxOutputTokens,
          timeoutMs: cfg.timeoutMs,
        },
      );
      const text = message.content
        .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
        .map((block) => block.text)
        .join('');
      return {
        text,
        stopReason: message.stopReason,
        errorMessage: message.errorMessage,
        usage: {
          inputTokens: message.usage.input,
          outputTokens: message.usage.output,
          costUsd: message.usage.cost.total,
        },
      };
    },
  };
}
