import { z } from 'zod';

// 04-scoring.md §2：用户偏好。默认值即种子数据。
export const PreferenceSchema = z.object({
  // 技能画像，注入到 Prompt，供 LLM 判断技术匹配
  skills: z
    .object({
      strong: z
        .array(z.string())
        .default([
          'TypeScript',
          'Node.js',
          'React',
          'PostgreSQL',
          'LLM 应用',
          'AI Agent',
          '爬虫与数据处理',
        ]),
      familiar: z.array(z.string()).default(['Python', 'Vue', 'Docker', '微信小程序']),
      avoid: z
        .array(z.string())
        .default(['iOS 原生', 'Android 原生', '嵌入式', '硬件', '游戏引擎']),
    })
    .prefault({}),
  tools: z.array(z.string()).default(['Claude Code', 'Pi Agent', 'Playwright']),
  // 个人画像自述（自由文本）：整体注入分析 Prompt，让 LLM 带着完整背景评估
  profileText: z.string().max(2000).default(''),

  targetHourlyCents: z.number().int().positive().default(20000), // 200 元/小时
  minBudgetCents: z.number().int().nonnegative().default(100000), // 1000 元
  riskBufferRate: z.number().min(0).max(1).default(0.2),
  platformFeeRates: z
    .record(z.string(), z.number().min(0).max(0.5)) // key 为 source code
    .default({ programmer_inn: 0.1, zbj: 0.2, manual: 0 }),

  developmentKeywords: z
    .array(z.string())
    .default([
      '开发',
      '系统',
      '后台',
      '小程序',
      'API',
      '接口',
      'SaaS',
      '网站',
      'Agent',
      '智能体',
      '爬虫',
    ]),
  automationKeywords: z
    .array(z.string())
    .default([
      '数据整理',
      'Excel',
      '表格',
      '录入',
      '批量',
      '报表',
      '文案',
      '翻译',
      '信息收集',
      '标注',
    ]),
  excludeKeywords: z
    .array(z.string())
    .default(['刷单', '刷量', '代考', '批量注册', '水军', '破解', '外挂', '驻场']),

  autoAnalyze: z.boolean().default(true),
  qualifiedThreshold: z.number().int().min(0).max(100).default(75),
  classificationMinConfidence: z.number().min(0).max(1).default(0.6),
});

export type Preference = z.infer<typeof PreferenceSchema>;
