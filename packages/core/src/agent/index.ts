// 05-agent.md §3: ScoutAgentService facade. No tools are passed to the LLM.
import type { z } from 'zod';

import {
  AutomationAnalysisSchema,
  ClassificationSchema,
  ProjectAnalysisSchema,
  type AutomationAnalysis,
  type Classification,
  type ProjectAnalysis,
} from '@os/shared';

import type { LlmClient } from './llm-client';
import { buildUserPrompt, type PromptContext } from './prompt-builder';
import { runStructured, type AgentRun } from './run-structured';
import { createSkillsLoader, type SkillId } from './skills-loader';

export type AnalysisContext = PromptContext & { signal: AbortSignal };

export type ScoutAgentConfig = {
  llm: LlmClient;
  maxOutputTokens: number;
  skillsDir?: string;
};

export type ScoutAgentService = {
  classify: (ctx: AnalysisContext) => Promise<AgentRun<Classification>>;
  analyzeProject: (ctx: AnalysisContext) => Promise<AgentRun<ProjectAnalysis>>;
  analyzeAutomation: (ctx: AnalysisContext) => Promise<AgentRun<AutomationAnalysis>>;
};

export function createScoutAgent(cfg: ScoutAgentConfig): ScoutAgentService {
  const loader = createSkillsLoader(cfg.skillsDir);
  const runFor = <T>(skillId: SkillId, schema: z.ZodType<T>) => {
    return (ctx: AnalysisContext): Promise<AgentRun<T>> =>
      runStructured({
        skill: loader.loadSkill(skillId),
        schema,
        userPrompt: buildUserPrompt(ctx),
        llm: cfg.llm,
        maxOutputTokens: cfg.maxOutputTokens,
        signal: ctx.signal,
      });
  };
  return {
    classify: runFor('classify', ClassificationSchema),
    analyzeProject: runFor('project-scout', ProjectAnalysisSchema),
    analyzeAutomation: runFor('automation-scout', AutomationAnalysisSchema),
  };
}
