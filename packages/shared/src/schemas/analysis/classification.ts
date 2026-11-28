import { z } from 'zod';

// 05-agent.md §5.1：分类输出 schema。
// 判定口径见 packages/skills/classify/SKILL.md。

export const CATEGORIES = ['development', 'automation', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];

export const ClassificationSchema = z.object({
  category: z.enum(CATEGORIES),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(300),
});
export type Classification = z.infer<typeof ClassificationSchema>;
