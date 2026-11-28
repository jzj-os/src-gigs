import { z } from 'zod';

import { DimensionJudgementSchema } from './score';

// LLM 分析结果 schema 的评分所需最小版本。
// 05-agent.md §5 会在此正式定义完整 schema（T-10，放 schemas/analysis/），
// 届时本文件将被完整版取代；字段名与 04-scoring.md §5.2/§5.3 的评分输入一致。
// 设计未覆盖：完整 schema 中的 summary、risks、customerQuestions 等字段与评分无关，
// 此处不定义，避免与 T-10 的正式版本冲突。

// 05-agent.md §5 合规红线枚举
export const ComplianceFlagSchema = z.enum([
  'platform_rule_violation',
  'fake_content',
  'bulk_account',
  'copyright',
  'personal_data_unauthorized',
  'illegal',
  'off_platform_trade',
]);
export type ComplianceFlag = z.infer<typeof ComplianceFlagSchema>;

// 04-scoring.md §5.2：开发项目评分输入
export const EstimatedEffortSchema = z.object({
  developmentHours: z.number().min(0),
  testingHours: z.number().min(0),
  deploymentHours: z.number().min(0),
  communicationHours: z.number().min(0),
  confidence: z.number().min(0).max(1),
});
export type EstimatedEffort = z.infer<typeof EstimatedEffortSchema>;

export const ProjectAnalysisResultSchema = z.object({
  commercialValue: DimensionJudgementSchema,
  techMatch: DimensionJudgementSchema,
  requirementClarity: DimensionJudgementSchema,
  deliveryRisk: DimensionJudgementSchema,
  aiCoverage: z.number().min(0).max(1),
  estimatedEffort: EstimatedEffortSchema,
  externalCostsCny: z.number().min(0),
  complianceFlags: z.array(ComplianceFlagSchema),
  missingInformation: z.array(z.string()),
  assumptions: z.array(z.string()),
});
export type ProjectAnalysisResult = z.infer<typeof ProjectAnalysisResultSchema>;

// 04-scoring.md §5.3：自动化兼职评分输入
export const AutomationEffortSchema = z.object({
  setupHours: z.number().min(0),
  runs: z.number().int().min(1),
  humanHoursPerRun: z.number().min(0),
  aiCostPerRunCny: z.number().min(0),
  confidence: z.number().min(0).max(1),
});
export type AutomationEffort = z.infer<typeof AutomationEffortSchema>;

export const AutomationAnalysisResultSchema = z.object({
  feasibility: DimensionJudgementSchema,
  repeatability: DimensionJudgementSchema,
  humanIntervention: DimensionJudgementSchema,
  complianceRisk: DimensionJudgementSchema,
  productizationPotential: DimensionJudgementSchema,
  effort: AutomationEffortSchema,
  externalCostsCny: z.number().min(0),
  complianceFlags: z.array(ComplianceFlagSchema),
  missingInformation: z.array(z.string()),
  assumptions: z.array(z.string()),
});
export type AutomationAnalysisResult = z.infer<typeof AutomationAnalysisResultSchema>;
