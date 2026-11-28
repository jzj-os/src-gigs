import { z } from 'zod';

// 04-scoring.md §3：评分策略。与偏好一起存在 settings 表的单行中。
// 修改后不影响历史 Score（Score 的 inputSnapshot 保存了计算时的值）。
export const ScoringPolicySchema = z.object({
  weights: z
    .object({
      development: z
        .object({
          commercialValue: z.number().default(25),
          techMatch: z.number().default(20),
          aiEfficiency: z.number().default(20),
          timeReturn: z.number().default(15),
          requirementClarity: z.number().default(10),
          deliveryRisk: z.number().default(10),
        })
        .prefault({}),
      automation: z
        .object({
          feasibility: z.number().default(30),
          incomeSpace: z.number().default(25),
          repeatability: z.number().default(20),
          humanIntervention: z.number().default(15),
          complianceRisk: z.number().default(10),
        })
        .prefault({}),
    })
    .prefault({}),
  unknownDimensionScore: z.number().min(0).max(100).default(40), // 未知维度的保守分
  uncertaintyBufferMax: z.number().min(0).max(1).default(0.3),
  priceHighMultiplier: z.number().min(1).default(1.3),
  priceRoundingCents: z.number().int().positive().default(10000), // 报价向上取整到 100 元
  // 时间收益曲线：时薪 / 目标时薪 → 分数，分段线性
  timeReturnCurve: z.array(z.tuple([z.number(), z.number()])).default([
    [0, 0],
    [0.5, 25],
    [1, 75],
    [1.5, 100],
  ]),
  recommendation: z
    .object({
      strongYes: z
        .object({ minScore: z.number().default(80), minConfidence: z.number().default(0.6) })
        .prefault({}),
      yes: z.object({ minScore: z.number().default(65) }).prefault({}),
      maybe: z.object({ minScore: z.number().default(50) }).prefault({}),
    })
    .prefault({}),
});

export type ScoringPolicy = z.infer<typeof ScoringPolicySchema>;
