import { z } from 'zod';

import { ComplianceFlagSchema, DimensionSchema, RiskSchema, StrListSchema } from './common';

// 05-agent.md §5.3：自动化兼职分析输出 schema。
// 字段含义与单位见 packages/skills/automation-scout/SKILL.md。

export const AUTOMATABLE_LEVELS = ['full', 'partial', 'manual'] as const;
export type AutomatableLevel = (typeof AUTOMATABLE_LEVELS)[number];

export const AUTOMATION_METHODS = ['script', 'rpa', 'llm', 'agent', 'human'] as const;
export type AutomationMethod = (typeof AUTOMATION_METHODS)[number];

export const AutomationAnalysisSchema = z.object({
  summary: z.string().max(500),
  workflow: z
    .array(
      z.object({
        step: z.string().max(200),
        automatable: z.enum(AUTOMATABLE_LEVELS),
        method: z.enum(AUTOMATION_METHODS),
      }),
    )
    .min(1)
    .max(20),
  inputRequirements: StrListSchema(10),
  outputRequirements: StrListSchema(10),
  acceptanceCriteria: StrListSchema(10),
  toolchain: StrListSchema(10, 100), // AUT-009
  humanCheckpoints: StrListSchema(10), // AUT-009
  feasibility: DimensionSchema,
  repeatability: DimensionSchema,
  humanIntervention: DimensionSchema,
  complianceRisk: DimensionSchema,
  productizationPotential: DimensionSchema,
  automationCoverage: z.number().min(0).max(1),
  effort: z.object({
    setupHours: z.number().min(0).max(500),
    runs: z.number().int().min(1).max(100_000),
    humanHoursPerRun: z.number().min(0).max(100),
    aiCostPerRunCny: z.number().min(0).max(10_000),
    confidence: z.number().min(0).max(1),
  }),
  externalCostsCny: z.number().min(0).max(1_000_000),
  risks: z.array(RiskSchema).max(10),
  complianceFlags: z.array(ComplianceFlagSchema).max(7),
  missingInformation: StrListSchema(10),
  customerQuestions: StrListSchema(10),
  assumptions: StrListSchema(10),
  followUpAdvice: z.string().max(500),
});
export type AutomationAnalysis = z.infer<typeof AutomationAnalysisSchema>;
