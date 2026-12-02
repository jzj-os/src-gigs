import {
  PreferenceSchema,
  ScoringPolicySchema,
  type Preference,
  type ScoringPolicy,
} from '@os/shared';

// 08-web.md §3.7：设置页。表单数字字段全部用字符串输入，
// 与 Preference / ScoringPolicy 的互转集中在这里，便于单元测试。

export type FormParseResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

const YUAN_PER_CENT = 100;

function centsToYuanText(cents: number): string {
  return String(cents / YUAN_PER_CENT);
}

function parseNumber(text: string): number | null {
  if (text.trim() === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

// ───────────── 偏好 ─────────────

export interface PreferenceFormValues {
  readonly skillsStrong: readonly string[];
  readonly skillsFamiliar: readonly string[];
  readonly skillsAvoid: readonly string[];
  readonly tools: readonly string[];
  readonly targetHourlyYuan: string;
  readonly minBudgetYuan: string;
  readonly riskBufferRate: string;
  readonly platformFeeRates: Readonly<Record<string, string>>;
  readonly developmentKeywords: readonly string[];
  readonly automationKeywords: readonly string[];
  readonly excludeKeywords: readonly string[];
  readonly autoAnalyze: boolean;
  readonly qualifiedThreshold: string;
  readonly classificationMinConfidence: string;
  readonly profileText: string;
}

export function preferenceToFormValues(pref: Preference): PreferenceFormValues {
  return {
    skillsStrong: pref.skills.strong,
    skillsFamiliar: pref.skills.familiar,
    skillsAvoid: pref.skills.avoid,
    tools: pref.tools,
    targetHourlyYuan: centsToYuanText(pref.targetHourlyCents),
    minBudgetYuan: centsToYuanText(pref.minBudgetCents),
    riskBufferRate: String(pref.riskBufferRate),
    platformFeeRates: Object.fromEntries(
      Object.entries(pref.platformFeeRates).map(([code, rate]) => [code, String(rate)]),
    ),
    developmentKeywords: pref.developmentKeywords,
    automationKeywords: pref.automationKeywords,
    excludeKeywords: pref.excludeKeywords,
    autoAnalyze: pref.autoAnalyze,
    qualifiedThreshold: String(pref.qualifiedThreshold),
    classificationMinConfidence: String(pref.classificationMinConfidence),
    profileText: pref.profileText,
  };
}

export function formValuesToPreference(
  values: PreferenceFormValues,
): { ok: true; preference: Preference } | { ok: false; message: string } {
  const targetHourlyYuan = parseNumber(values.targetHourlyYuan);
  if (targetHourlyYuan === null) return { ok: false, message: '目标时薪须为数字（元）' };
  const minBudgetYuan = parseNumber(values.minBudgetYuan);
  if (minBudgetYuan === null) return { ok: false, message: '最低预算须为数字（元）' };
  const riskBufferRate = parseNumber(values.riskBufferRate);
  if (riskBufferRate === null) return { ok: false, message: '风险缓冲须为 0-1 的小数' };
  const qualifiedThreshold = parseNumber(values.qualifiedThreshold);
  if (qualifiedThreshold === null) return { ok: false, message: '达标分数线须为 0-100 的整数' };
  const classificationMinConfidence = parseNumber(values.classificationMinConfidence);
  if (classificationMinConfidence === null) {
    return { ok: false, message: '分类最低置信度须为 0-1 的小数' };
  }
  const rates: Record<string, number> = {};
  for (const [code, text] of Object.entries(values.platformFeeRates)) {
    const rate = parseNumber(text);
    if (rate === null) return { ok: false, message: `平台费率不合法：${code}` };
    rates[code] = rate;
  }

  const parsed = PreferenceSchema.safeParse({
    skills: {
      strong: values.skillsStrong,
      familiar: values.skillsFamiliar,
      avoid: values.skillsAvoid,
    },
    tools: values.tools,
    targetHourlyCents: Math.round(targetHourlyYuan * YUAN_PER_CENT),
    minBudgetCents: Math.round(minBudgetYuan * YUAN_PER_CENT),
    riskBufferRate,
    platformFeeRates: rates,
    developmentKeywords: values.developmentKeywords,
    automationKeywords: values.automationKeywords,
    excludeKeywords: values.excludeKeywords,
    autoAnalyze: values.autoAnalyze,
    qualifiedThreshold,
    classificationMinConfidence,
    profileText: values.profileText,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: issue?.message ?? '偏好设置不合法' };
  }
  return { ok: true, preference: parsed.data };
}

// ───────────── 评分策略 ─────────────

export interface PolicyFormValues {
  readonly developmentWeights: Readonly<Record<string, string>>;
  readonly automationWeights: Readonly<Record<string, string>>;
  readonly unknownDimensionScore: string;
  readonly uncertaintyBufferMax: string;
  readonly priceHighMultiplier: string;
  readonly priceRoundingYuan: string;
  readonly timeReturnCurve: readonly { ratio: string; score: string }[];
  readonly strongYesMinScore: string;
  readonly strongYesMinConfidence: string;
  readonly yesMinScore: string;
  readonly maybeMinScore: string;
}

const DEV_WEIGHT_KEYS = [
  'commercialValue',
  'techMatch',
  'aiEfficiency',
  'timeReturn',
  'requirementClarity',
  'deliveryRisk',
] as const;
const AUTO_WEIGHT_KEYS = [
  'feasibility',
  'incomeSpace',
  'repeatability',
  'humanIntervention',
  'complianceRisk',
] as const;

export function policyToFormValues(policy: ScoringPolicy): PolicyFormValues {
  const weightTexts = (keys: readonly string[], weights: Record<string, number>) =>
    Object.fromEntries(keys.map((key) => [key, String(weights[key] ?? 0)]));
  return {
    developmentWeights: weightTexts(DEV_WEIGHT_KEYS, policy.weights.development),
    automationWeights: weightTexts(AUTO_WEIGHT_KEYS, policy.weights.automation),
    unknownDimensionScore: String(policy.unknownDimensionScore),
    uncertaintyBufferMax: String(policy.uncertaintyBufferMax),
    priceHighMultiplier: String(policy.priceHighMultiplier),
    priceRoundingYuan: centsToYuanText(policy.priceRoundingCents),
    timeReturnCurve: policy.timeReturnCurve.map(([ratio, score]) => ({
      ratio: String(ratio),
      score: String(score),
    })),
    strongYesMinScore: String(policy.recommendation.strongYes.minScore),
    strongYesMinConfidence: String(policy.recommendation.strongYes.minConfidence),
    yesMinScore: String(policy.recommendation.yes.minScore),
    maybeMinScore: String(policy.recommendation.maybe.minScore),
  };
}

function parseWeights(
  texts: Readonly<Record<string, string>>,
  keys: readonly string[],
  message: string,
): { weights?: Record<string, number>; error?: string } {
  const weights: Record<string, number> = {};
  for (const key of keys) {
    const value = parseNumber(texts[key] ?? '');
    if (value === null) return { error: message };
    weights[key] = value;
  }
  return { weights };
}

export function formValuesToPolicy(
  values: PolicyFormValues,
): { ok: true; policy: ScoringPolicy } | { ok: false; message: string } {
  const dev = parseWeights(values.developmentWeights, DEV_WEIGHT_KEYS, '开发项目权重须为数字');
  if (dev.error !== undefined) return { ok: false, message: dev.error };
  const auto = parseWeights(values.automationWeights, AUTO_WEIGHT_KEYS, '自动化兼职权重须为数字');
  if (auto.error !== undefined) return { ok: false, message: auto.error };

  const unknownDimensionScore = parseNumber(values.unknownDimensionScore);
  if (unknownDimensionScore === null) return { ok: false, message: 'unknown 保守分须为数字' };
  const priceHighMultiplier = parseNumber(values.priceHighMultiplier);
  if (priceHighMultiplier === null) return { ok: false, message: '报价上浮系数须为数字' };
  const priceRoundingYuan = parseNumber(values.priceRoundingYuan);
  if (priceRoundingYuan === null) return { ok: false, message: '报价取整须为数字（元）' };
  const uncertaintyBufferMax = parseNumber(values.uncertaintyBufferMax);
  if (uncertaintyBufferMax === null) return { ok: false, message: '不确定性缓冲上限须为数字' };
  const curve = values.timeReturnCurve.map((point) => {
    const ratio = parseNumber(point.ratio);
    const score = parseNumber(point.score);
    return ratio === null || score === null ? null : ([ratio, score] as [number, number]);
  });
  if (curve.some((point) => point === null)) {
    return { ok: false, message: '时间收益曲线的坐标须为数字' };
  }
  const strongYesMinScore = parseNumber(values.strongYesMinScore);
  const strongYesMinConfidence = parseNumber(values.strongYesMinConfidence);
  const yesMinScore = parseNumber(values.yesMinScore);
  const maybeMinScore = parseNumber(values.maybeMinScore);
  if (
    strongYesMinScore === null ||
    strongYesMinConfidence === null ||
    yesMinScore === null ||
    maybeMinScore === null
  ) {
    return { ok: false, message: '推荐阈值须为数字' };
  }

  const parsed = ScoringPolicySchema.safeParse({
    weights: { development: dev.weights, automation: auto.weights },
    unknownDimensionScore,
    uncertaintyBufferMax,
    priceHighMultiplier,
    priceRoundingCents: Math.round(priceRoundingYuan * YUAN_PER_CENT),
    timeReturnCurve: curve.filter((point) => point !== null),
    recommendation: {
      strongYes: { minScore: strongYesMinScore, minConfidence: strongYesMinConfidence },
      yes: { minScore: yesMinScore },
      maybe: { minScore: maybeMinScore },
    },
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: issue?.message ?? '评分策略不合法' };
  }
  return { ok: true, policy: parsed.data };
}
