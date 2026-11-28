# 04 评分与收益

代码位置：`packages/core/src/scoring/`。全部为纯函数，不访问数据库、不读时钟、不调用 LLM。输入相同则输出相同。行覆盖率和分支覆盖率要求 ≥ 95%。

`ScoreBreakdown`、`Economics` 类型和对应的 Zod schema 放在 `packages/shared/src/schemas/score.ts`，前端渲染评分明细时复用。

常量 `SCORING_CODE_VERSION = 'scoring@1'`。任何会改变计算结果的代码修改都必须递增此版本。

## 1. 分工原则

| 由 LLM 给出 | 由代码计算 |
| --- | --- |
| 各定性维度的等级（0–5）、证据、置信度 | 维度分换算、加权总分、总置信度 |
| 工时估算、AI 覆盖率、外部成本估计 | 报价区间、净收入、时薪 |
| 合规红线标记 | 推荐等级、一票否决 |

LLM 输出中**不存在**总分、报价金额、时薪字段。即使 LLM 输出了，Zod schema 也会剥离。

## 2. 偏好 `PreferenceSchema`

`packages/shared/src/schemas/preference.ts`。默认值即种子数据。

```typescript
export const PreferenceSchema = z.object({
  // 技能画像，注入到 Prompt，供 LLM 判断技术匹配
  skills: z.object({
    strong: z.array(z.string()).default(['TypeScript', 'Node.js', 'React', 'PostgreSQL', 'LLM 应用', 'AI Agent', '爬虫与数据处理']),
    familiar: z.array(z.string()).default(['Python', 'Vue', 'Docker', '微信小程序']),
    avoid: z.array(z.string()).default(['iOS 原生', 'Android 原生', '嵌入式', '硬件', '游戏引擎']),
  }),
  tools: z.array(z.string()).default(['Claude Code', 'Pi Agent', 'Playwright']),

  targetHourlyCents: z.number().int().positive().default(20000),       // 200 元/小时
  minBudgetCents: z.number().int().nonnegative().default(100000),       // 1000 元
  riskBufferRate: z.number().min(0).max(1).default(0.2),
  platformFeeRates: z.record(z.string(), z.number().min(0).max(0.5))   // key 为 source code
    .default({ programmer_inn: 0.1, zbj: 0.2, manual: 0 }),

  developmentKeywords: z.array(z.string()).default(['开发', '系统', '后台', '小程序', 'API', '接口', 'SaaS', '网站', 'Agent', '智能体', '爬虫']),
  automationKeywords: z.array(z.string()).default(['数据整理', 'Excel', '表格', '录入', '批量', '报表', '文案', '翻译', '信息收集', '标注']),
  excludeKeywords: z.array(z.string()).default(['刷单', '刷量', '代考', '批量注册', '水军', '破解', '外挂', '驻场']),

  autoAnalyze: z.boolean().default(true),
  qualifiedThreshold: z.number().int().min(0).max(100).default(75),
  classificationMinConfidence: z.number().min(0).max(1).default(0.6),
});
```

## 3. 评分策略 `ScoringPolicySchema`

`packages/shared/src/schemas/scoring-policy.ts`。偏好和策略都存在 `settings` 表的单行中。修改后不影响历史 Score（Score 的 `inputSnapshot` 保存了计算时的值）。

```typescript
export const ScoringPolicySchema = z.object({
  weights: z.object({
    development: z.object({
      commercialValue: z.number().default(25),
      techMatch: z.number().default(20),
      aiEfficiency: z.number().default(20),
      timeReturn: z.number().default(15),
      requirementClarity: z.number().default(10),
      deliveryRisk: z.number().default(10),
    }),
    automation: z.object({
      feasibility: z.number().default(30),
      incomeSpace: z.number().default(25),
      repeatability: z.number().default(20),
      humanIntervention: z.number().default(15),
      complianceRisk: z.number().default(10),
    }),
  }),
  unknownDimensionScore: z.number().min(0).max(100).default(40),  // 未知维度的保守分
  uncertaintyBufferMax: z.number().min(0).max(1).default(0.3),
  priceHighMultiplier: z.number().min(1).default(1.3),
  priceRoundingCents: z.number().int().positive().default(10000),  // 报价向上取整到 100 元
  // 时间收益曲线：时薪 / 目标时薪 → 分数，分段线性
  timeReturnCurve: z.array(z.tuple([z.number(), z.number()]))
    .default([[0, 0], [0.5, 25], [1, 75], [1.5, 100]]),
  recommendation: z.object({
    strongYes: z.object({ minScore: z.number().default(80), minConfidence: z.number().default(0.6) }),
    yes: z.object({ minScore: z.number().default(65) }),
    maybe: z.object({ minScore: z.number().default(50) }),
  }),
});
```

权重不要求合计 100，计算时按 `Σw` 归一化。设置页保存时提示合计值。

## 4. 维度定义

### 4.1 LLM 维度的统一结构

```typescript
type DimensionJudgement = {
  level: 0 | 1 | 2 | 3 | 4 | 5 | null;   // null = 信息不足无法判断
  confidence: number;                     // 0–1
  evidence: string[];                     // 1–5 条，引用需求原文或说明推理
};
```

换算：`score = level * 20`；`level=null` 时 `score = policy.unknownDimensionScore`，`confidence = 0`，`unknown = true`。

### 4.2 开发项目（development）

| key | 名称 | 来源 | 计算 |
| --- | --- | --- | --- |
| `commercialValue` | 商业价值 | LLM `commercialValue` | 预算合理性、付款条件、客户需求明确程度 |
| `techMatch` | 技术匹配 | LLM `techMatch` | 对照 `preference.skills` |
| `aiEfficiency` | AI 开发效率 | LLM `aiCoverage`（0–1） | `score = round(aiCoverage * 100)`，`confidence = estimatedEffort.confidence` |
| `timeReturn` | 时间收益 | 代码 | `ratio = hourlyNet / targetHourly`，按 `timeReturnCurve` 插值。预算未知 → unknown |
| `requirementClarity` | 需求确定性 | LLM `requirementClarity` | |
| `deliveryRisk` | 交付风险 | LLM `deliveryRisk` | 等级含义"风险越低等级越高" |

### 4.3 自动化兼职（automation）

| key | 名称 | 来源 | 计算 |
| --- | --- | --- | --- |
| `feasibility` | 自动化可行性 | LLM `feasibility` | |
| `incomeSpace` | 收益空间 | 代码 | 同 timeReturn 曲线。预算未知 → unknown |
| `repeatability` | 重复执行价值 | LLM `repeatability` | |
| `humanIntervention` | 人工介入成本 | LLM `humanIntervention` | 人工介入越少等级越高 |
| `complianceRisk` | 合规与交付风险 | LLM `complianceRisk` | 风险越低等级越高 |

`productizationPotential`（产品化潜力）由 LLM 输出，展示但不计入总分。

## 5. 收益与报价

`scoring/economics.ts`。中间计算用分（整数）和小时（浮点），最终金额 `Math.round`。

### 5.1 预算取值

```text
budgetCents =
  min 和 max 都有 → (min + max) / 2
  只有 max       → max
  只有 min       → min
  都没有         → null
```

### 5.2 开发项目

输入：`estimatedEffort { developmentHours, testingHours, deploymentHours, communicationHours, confidence }`、`externalCostsCny`（LLM 估计的服务器、第三方 API、素材等，单位元）、`preference`、`policy`、`feeRate = platformFeeRates[sourceCode] ?? 0`。

```text
humanHours      = development + testing + deployment + communication       // LLM 估算的是本人借助 AI 工具时的实际投入
externalCents   = externalCostsCny * 100
uncertainty     = (1 - effort.confidence) * policy.uncertaintyBufferMax
bufferedHours   = humanHours * (1 + preference.riskBufferRate + uncertainty)

floorPrice       = ceilTo( (humanHours    * targetHourly + externalCents) / (1 - feeRate), rounding )
recommendedPrice = ceilTo( (bufferedHours * targetHourly + externalCents) / (1 - feeRate), rounding )
highPrice        = ceilTo( recommendedPrice * policy.priceHighMultiplier, rounding )

revenueBasis    = budgetCents ?? recommendedPrice          // 记录 revenueBasisSource: 'budget' | 'recommended_price'
netIncome       = revenueBasis * (1 - feeRate) - externalCents
hourlyNet       = humanHours > 0 ? netIncome / humanHours : null
```

`timeReturn` 维度只在 `revenueBasisSource='budget'` 时计算，否则为 unknown（用推荐报价算时薪会自我循环，必然接近目标时薪）。

标记：
- `budgetCents != null && budgetCents < floorPrice` → flags 加 `budget_below_floor`。
- `humanHours == 0` → flags 加 `zero_hours`，`timeReturn` unknown。

### 5.3 自动化兼职

输入：`setupHours`（一次性搭建）、`runs`（本单预计执行次数，≥1）、`humanHoursPerRun`（每次审核、异常处理、沟通）、`aiCostPerRunCny`（每次模型/工具费用）、`externalCostsCny`。

```text
humanHours  = setupHours + humanHoursPerRun * runs
costCents   = (aiCostPerRunCny * runs + externalCostsCny) * 100
revenue     = budgetCents                                   // 自动化兼职不生成报价建议
netIncome   = revenue == null ? null : revenue * (1 - feeRate) - costCents
hourlyNet   = netIncome == null || humanHours == 0 ? null : netIncome / humanHours
```

### 5.4 输出 `Economics`

```typescript
type Economics = {
  currency: 'CNY';
  humanHours: number;
  bufferedHours?: number;                 // 仅 development
  externalCostCents: number;
  feeRate: number;
  revenueBasisCents: number | null;
  revenueBasisSource: 'budget' | 'recommended_price' | null;
  netIncomeCents: number | null;
  hourlyNetCents: number | null;
  price?: { floorCents: number; recommendedCents: number; highCents: number };   // 仅 development
  assumptions: string[];                  // 代码生成的计算说明 + LLM 给出的假设
  flags: string[];
};
```

`assumptions` 中代码生成的部分示例：`"目标时薪 200 元，风险缓冲 20%，不确定性缓冲 9%"`、`"平台费率 10%"`、`"客户预算未知，收益按推荐报价估算"`。

## 6. 总分、置信度、推荐

```text
dims         = 当前分类的全部维度 { key, weight, score(0–100), confidence, unknown, evidence, source }
totalScore   = round( Σ(weight * score) / Σ(weight) )
confidence   = round2( Σ(weight * confidence) / Σ(weight) )        // unknown 维度 confidence = 0
```

推荐等级：

```text
if veto                                                           → no
else if total >= strongYes.minScore && confidence >= strongYes.minConfidence → strong_yes
else if total >= yes.minScore                                     → yes
else if total >= maybe.minScore                                   → maybe
else                                                              → no
```

一票否决 `veto`（任一成立）：
- LLM 输出 `complianceFlags` 非空（如：要求违反平台规则、虚假内容、批量注册、侵权、未授权的个人数据处理）。
- development：`techMatch.level` 为 0 或 1 且 `confidence >= 0.7`。

否决时 `breakdown.vetoReasons` 记录原因，总分照常计算并展示。

`ScoreBreakdown`：

```typescript
type ScoreBreakdown = {
  category: 'development' | 'automation';
  dimensions: Array<{
    key: string; label: string; weight: number;
    score: number; confidence: number; unknown: boolean;
    source: 'llm' | 'computed';
    evidence: string[];
  }>;
  unknownCount: number;
  missingInformation: string[];   // 来自 LLM
  vetoReasons: string[];
  penalties: string[];            // 人读说明，如 "预算未知：时间收益按保守分 40 计"
};
```

## 7. 函数签名

```typescript
export function scoreDevelopment(input: {
  analysis: ProjectAnalysisResult;   // 05-agent.md §5.2
  budget: { minCents: number | null; maxCents: number | null };
  sourceCode: string;
  preference: Preference;
  policy: ScoringPolicy;
}): ScoreOutput;

export function scoreAutomation(input: { analysis: AutomationAnalysisResult; budget; sourceCode; preference; policy }): ScoreOutput;

export type ScoreOutput = {
  totalScore: number;
  confidence: number;
  recommendation: Recommendation;
  breakdown: ScoreBreakdown;
  economics: Economics;
  scoringVersion: string;
};

export function interpolate(curve: ReadonlyArray<readonly [number, number]>, x: number): number; // 超出范围取端点值
export function ceilTo(cents: number, step: number): number;
```

## 8. 实际收益（复盘）

`scoring/actual.ts`：

```text
actualNet      = contractCents - platformFeeCents - toolCostCents - otherCostCents
actualHourly   = actualHours > 0 ? actualNet / actualHours : null
hoursDeviation = (actualHours - estimatedHumanHours) / estimatedHumanHours     // 取接单前最近一次 Score
hourlyDeviation= (actualHourly - estimatedHourly) / estimatedHourly
```

Analytics 页按分类汇总：接单数、成交总额、实际总工时、平均实际时薪、平均工时偏差、转化率（accepted+completed / 已分析数）。

## 9. 测试用例（TDD 时先写这些）

| 用例 | 期望 |
| --- | --- |
| 全部维度 level=5，预算充足 | total=100，recommendation=strong_yes |
| 预算未知 | timeReturn unknown，score=40，confidence 下降，penalties 含说明 |
| 权重合计 50（非 100） | 结果与权重 ×2 时一致 |
| complianceFlags 非空 | recommendation=no，总分仍计算 |
| 预算低于 floorPrice | flags 含 budget_below_floor |
| humanHours=0 | 不抛异常，timeReturn unknown |
| 时薪比 0.75 | timeReturn=50（曲线插值） |
| 时薪比 3.0 | timeReturn=100（端点） |
| ceilTo(123456, 10000) | 130000 |
| 同一输入调用两次 | 深度相等 |
