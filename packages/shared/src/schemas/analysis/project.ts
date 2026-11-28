import { z } from 'zod';

import { ComplianceFlagSchema, DimensionSchema, RiskSchema, StrListSchema } from './common';

// 05-agent.md §5.2：开发项目分析输出 schema。
// 字段含义与单位见 packages/skills/project-scout/SKILL.md。

export const ProjectAnalysisSchema = z.object({
  summary: z.string().max(500),
  businessGoal: z.string().max(300),
  functionalScope: StrListSchema(20),
  deliverables: StrListSchema(10),
  implicitRequirements: StrListSchema(10), // PRO-002 部署、运维、数据、安全、账号、第三方依赖
  technicalPlan: z.object({
    stack: StrListSchema(10, 100),
    modules: StrListSchema(15),
    approach: z.string().max(800),
  }),
  commercialValue: DimensionSchema,
  techMatch: DimensionSchema,
  requirementClarity: DimensionSchema,
  deliveryRisk: DimensionSchema,
  aiCoverage: z.number().min(0).max(1),
  aiCoverageNote: z.string().max(300), // 哪些部分适合 AI，哪些必须人工
  estimatedEffort: z.object({
    developmentHours: z.number().min(0).max(2000),
    testingHours: z.number().min(0).max(1000),
    deploymentHours: z.number().min(0).max(500),
    communicationHours: z.number().min(0).max(500),
    confidence: z.number().min(0).max(1),
  }),
  externalCostsCny: z.number().min(0).max(1_000_000),
  risks: z.array(RiskSchema).max(10),
  complianceFlags: z.array(ComplianceFlagSchema).max(7),
  missingInformation: StrListSchema(10),
  customerQuestions: StrListSchema(10),
  assumptions: StrListSchema(10),
  followUpAdvice: z.string().max(500), // PRO-010 是否跟进及沟通策略
});
export type ProjectAnalysis = z.infer<typeof ProjectAnalysisSchema>;
