import { z } from 'zod';

// 04-scoring.md：评分输出类型。前端渲染评分明细时复用（§5.4、§6）。
// Zod 4 对象默认剥离未知字段，因此 LLM 误输出的总分、报价金额等会被丢弃（§1）。

// 推荐等级（§6）
export const RecommendationSchema = z.enum(['strong_yes', 'yes', 'maybe', 'no']);
export type Recommendation = z.infer<typeof RecommendationSchema>;

// 04-scoring.md §4.1：LLM 维度的统一结构
export const DimensionJudgementSchema = z.object({
  level: z
    .union([
      z.literal(0),
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
    ])
    .nullable(), // null = 信息不足无法判断
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string()).min(1).max(5), // 1-5 条，引用需求原文或说明推理
});
export type DimensionJudgement = z.infer<typeof DimensionJudgementSchema>;

// §6 dims 中单个维度的评分明细
export const ScoreDimensionSchema = z.object({
  key: z.string(),
  label: z.string(),
  weight: z.number(),
  score: z.number(), // 0-100
  confidence: z.number(), // 0-1，unknown 维度为 0
  unknown: z.boolean(),
  source: z.enum(['llm', 'computed']),
  evidence: z.array(z.string()),
});
export type ScoreDimension = z.infer<typeof ScoreDimensionSchema>;

// §6 ScoreBreakdown
export const ScoreBreakdownSchema = z.object({
  category: z.enum(['development', 'automation']),
  dimensions: z.array(ScoreDimensionSchema),
  unknownCount: z.number().int().nonnegative(),
  missingInformation: z.array(z.string()), // 来自 LLM
  vetoReasons: z.array(z.string()),
  penalties: z.array(z.string()), // 人读说明
});
export type ScoreBreakdown = z.infer<typeof ScoreBreakdownSchema>;

// §5.4 Economics（price 与 bufferedHours 仅 development 输出）
export const PriceSuggestionSchema = z.object({
  floorCents: z.number().int(),
  recommendedCents: z.number().int(),
  highCents: z.number().int(),
});
export type PriceSuggestion = z.infer<typeof PriceSuggestionSchema>;

export const EconomicsSchema = z.object({
  currency: z.literal('CNY'),
  humanHours: z.number(),
  bufferedHours: z.number().optional(),
  externalCostCents: z.number(),
  feeRate: z.number(),
  revenueBasisCents: z.number().nullable(),
  revenueBasisSource: z.enum(['budget', 'recommended_price']).nullable(),
  netIncomeCents: z.number().nullable(),
  hourlyNetCents: z.number().nullable(),
  price: PriceSuggestionSchema.optional(),
  assumptions: z.array(z.string()), // 代码生成的计算说明 + LLM 给出的假设
  flags: z.array(z.string()),
});
export type Economics = z.infer<typeof EconomicsSchema>;

// §7 ScoreOutput
export const ScoreOutputSchema = z.object({
  totalScore: z.number(),
  confidence: z.number(),
  recommendation: RecommendationSchema,
  breakdown: ScoreBreakdownSchema,
  economics: EconomicsSchema,
  scoringVersion: z.string(),
});
export type ScoreOutput = z.infer<typeof ScoreOutputSchema>;
