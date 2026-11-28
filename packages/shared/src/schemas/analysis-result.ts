import { z } from 'zod';

import { ComplianceFlagSchema } from './analysis/common';
import { AutomationAnalysisSchema } from './analysis/automation';
import { ProjectAnalysisSchema } from './analysis/project';

// 05-agent.md §5：完整 schema 定义在 schemas/analysis/，本文件从完整 schema
// 派生评分（04-scoring.md）所需的字段子集，保证评分代码的输入类型不变。

// 评分所需的开发项目字段（04-scoring.md §5.2）
export const ProjectAnalysisResultSchema = ProjectAnalysisSchema.pick({
  commercialValue: true,
  techMatch: true,
  requirementClarity: true,
  deliveryRisk: true,
  aiCoverage: true,
  estimatedEffort: true,
  externalCostsCny: true,
  complianceFlags: true,
  missingInformation: true,
  assumptions: true,
});
export type ProjectAnalysisResult = z.infer<typeof ProjectAnalysisResultSchema>;

// 评分所需的自动化兼职字段（04-scoring.md §5.3）
export const AutomationAnalysisResultSchema = AutomationAnalysisSchema.pick({
  feasibility: true,
  repeatability: true,
  humanIntervention: true,
  complianceRisk: true,
  productizationPotential: true,
  effort: true,
  externalCostsCny: true,
  complianceFlags: true,
  missingInformation: true,
  assumptions: true,
});
export type AutomationAnalysisResult = z.infer<typeof AutomationAnalysisResultSchema>;

// 完整 schema 与公共类型（Agent、前端复用）
export { AutomationAnalysisSchema, type AutomationAnalysis } from './analysis/automation';
export { ClassificationSchema, type Classification } from './analysis/classification';
export {
  ComplianceFlagSchema,
  type ComplianceFlag,
} from './analysis/common';
export { ProjectAnalysisSchema, type ProjectAnalysis } from './analysis/project';

// 评分使用的工时/成本子结构类型
export type EstimatedEffort = z.infer<typeof ProjectAnalysisResultSchema>['estimatedEffort'];
export type AutomationEffort = z.infer<typeof AutomationAnalysisResultSchema>['effort'];
