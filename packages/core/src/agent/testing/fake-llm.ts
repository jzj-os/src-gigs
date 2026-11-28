import type { CompleteRequest, LlmClient, LlmCompleteResult } from '../llm-client';
import type { SkillId } from '../skills-loader';

// 05-agent.md §2 testing/fake-llm.ts：
// 按请求 system 中包含的 skill 名返回预设输出，供 runStructured 单元测试使用。

export type FakeResponse =
  | string
  | {
      text?: string;
      stopReason?: LlmCompleteResult['stopReason'];
      errorMessage?: string;
      usage?: { inputTokens: number; outputTokens: number; costUsd: number };
      // 模拟 llm.complete 本身抛异常（网络错误）
      networkError?: string;
    };

const DEFAULT_USAGE = { inputTokens: 10, outputTokens: 5, costUsd: 0.01 } as const;

export type FakeLlmCall = {
  system: string;
  messages: CompleteRequest['messages'];
  maxOutputTokens: number;
  signal: AbortSignal;
};

export type FakeLlm = LlmClient & {
  readonly calls: FakeLlmCall[];
};

// 按 system 中出现的 skill 名（最长优先）匹配预设脚本
function matchSkill(system: string, scripted: Partial<Record<SkillId, unknown>>): SkillId {
  const ids = Object.keys(scripted) as SkillId[];
  const hit = ids.filter((id) => system.includes(id)).sort((a, b) => b.length - a.length)[0];
  if (hit === undefined) {
    throw new Error(
      `FakeLlm: system prompt did not contain any scripted skill name (${ids.join(', ')})`,
    );
  }
  return hit;
}

export function createFakeLlm(scripts: Partial<Record<SkillId, FakeResponse[]>>): FakeLlm {
  const calls: FakeLlmCall[] = [];
  const cursors = new Map<string, number>();
  return {
    modelId: 'fake-model',
    calls,
    async complete(req) {
      calls.push({
        system: req.system,
        messages: req.messages,
        maxOutputTokens: req.maxOutputTokens,
        signal: req.signal,
      });
      const skill = matchSkill(req.system, scripts);
      const script = scripts[skill] ?? [];
      const cursor = cursors.get(skill) ?? 0;
      cursors.set(skill, cursor + 1);
      const response: FakeResponse | undefined = script[cursor] ?? script[script.length - 1];
      if (response === undefined) {
        throw new Error(`FakeLlm: skill "${skill}" has no scripted response (call #${cursor + 1})`);
      }
      const res = typeof response === 'string' ? { text: response } : response;
      if (res.networkError !== undefined) {
        throw new Error(res.networkError);
      }
      return {
        text: res.text ?? '',
        stopReason: res.stopReason ?? 'stop',
        errorMessage: res.errorMessage,
        usage: res.usage ?? { ...DEFAULT_USAGE },
      };
    },
  };
}
