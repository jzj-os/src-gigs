import { z } from 'zod';

// 05-agent.md §5：分析输出 schema 的公共片段。

// 等级 0-5，null = 信息不足无法判断
export const LevelSchema = z
  .union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
  ])
  .nullable();
export type Level = z.infer<typeof LevelSchema>;

// 04-scoring.md §4.1：LLM 维度的统一结构
export const DimensionSchema = z.object({
  level: LevelSchema,
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string().max(300)).min(1).max(5),
});
export type Dimension = z.infer<typeof DimensionSchema>;

export const RISK_TYPES = [
  'scope',
  'acceptance',
  'client_dependency',
  'technical',
  'schedule',
  'payment',
  'after_sales',
  'compliance',
  'other',
] as const;
export type RiskType = (typeof RISK_TYPES)[number];

export const RISK_SEVERITIES = ['low', 'medium', 'high'] as const;
export type RiskSeverity = (typeof RISK_SEVERITIES)[number];

export const RiskSchema = z.object({
  type: z.enum(RISK_TYPES),
  severity: z.enum(RISK_SEVERITIES),
  description: z.string().max(300),
  mitigation: z.string().max(300).optional(),
});
export type Risk = z.infer<typeof RiskSchema>;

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

// 上限受控的字符串列表，避免模型输出过长
export const StrListSchema = (max: number, len = 300) =>
  z.array(z.string().max(len)).max(max);
