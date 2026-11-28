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

// 内置默认脚本（E2E LLM_FAKE=true 时"录入 → 分析 → 出分"全链路可用）：
// classify 返回 development + 置信度 0.9；project/automation 返回能通过
// schema 的最小合法输出（各维度 level 3 / confidence 0.6 / evidence 一条）。
const dimension = (evidence: string) => ({
  level: 3,
  confidence: 0.6,
  evidence: [evidence],
});

const DEFAULT_RESPONSES: Record<SkillId, string> = {
  classify: JSON.stringify({
    category: 'development',
    confidence: 0.9,
    reason: 'FakeLlm 默认：按开发项目处理',
  }),
  'project-scout': JSON.stringify({
    summary: 'FakeLlm 默认：这是一个可交付的开发项目需求。',
    businessGoal: '为客户实现一个可用的小型系统',
    functionalScope: ['核心功能模块'],
    deliverables: ['可运行的源码与部署说明'],
    implicitRequirements: ['基础部署与运维'],
    technicalPlan: {
      stack: ['TypeScript', 'PostgreSQL'],
      modules: ['前端', '后端'],
      approach: '按标准分层架构实现，先核心功能后外围。',
    },
    commercialValue: dimension('需求含明确付费意向'),
    techMatch: dimension('技术栈常见，匹配度高'),
    requirementClarity: dimension('描述基本清晰'),
    deliveryRisk: dimension('范围可控'),
    aiCoverage: 0.7,
    aiCoverageNote: '常规增删改查适合 AI，部署联调需人工',
    estimatedEffort: {
      developmentHours: 20,
      testingHours: 4,
      deploymentHours: 2,
      communicationHours: 2,
      confidence: 0.6,
    },
    externalCostsCny: 0,
    risks: [],
    complianceFlags: [],
    missingInformation: ['验收标准未明确'],
    customerQuestions: ['交付验收标准是什么？'],
    assumptions: ['按单人开发估算'],
    followUpAdvice: '可跟进，先确认验收标准与预算。',
  }),
  'automation-scout': JSON.stringify({
    summary: 'FakeLlm 默认：这是一个可部分自动化的流程需求。',
    workflow: [{ step: '收集数据', automatable: 'partial', method: 'script' }],
    inputRequirements: ['来源数据文件'],
    outputRequirements: ['处理结果表'],
    acceptanceCriteria: ['输出数据完整'],
    toolchain: ['Node.js'],
    humanCheckpoints: ['结果抽查'],
    feasibility: dimension('流程规则明确'),
    repeatability: dimension('周期性重复执行'),
    humanIntervention: dimension('需少量人工确认'),
    complianceRisk: dimension('无明显合规风险'),
    productizationPotential: dimension('可复用为模板'),
    automationCoverage: 0.7,
    effort: {
      setupHours: 8,
      runs: 20,
      humanHoursPerRun: 0.5,
      aiCostPerRunCny: 1,
      confidence: 0.6,
    },
    externalCostsCny: 0,
    risks: [],
    complianceFlags: [],
    missingInformation: ['数据来源未明确'],
    customerQuestions: ['数据来源和频率是什么？'],
    assumptions: ['按每月 20 次执行估算'],
    followUpAdvice: '可跟进，先确认数据来源。',
  }),
};

export type FakeLlmCall = {
  system: string;
  messages: CompleteRequest['messages'];
  maxOutputTokens: number;
  signal: AbortSignal;
};

export type FakeLlm = LlmClient & {
  readonly calls: FakeLlmCall[];
};

// 按 system 中出现的 skill 名（最长优先）匹配预设脚本；
// 无自定义脚本时退回内置默认脚本
function matchSkill(system: string, scripted: Partial<Record<SkillId, unknown>>): SkillId {
  const ids =
    Object.keys(scripted).length > 0
      ? (Object.keys(scripted) as SkillId[])
      : (Object.keys(DEFAULT_RESPONSES) as SkillId[]);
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
      // 无脚本（或脚本耗尽且为空数组）时使用内置默认输出
      const fallbackText = DEFAULT_RESPONSES[skill];
      const res: FakeResponse =
        response === undefined
          ? { text: fallbackText }
          : typeof response === 'string'
            ? { text: response }
            : response;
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
