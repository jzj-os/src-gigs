// 03-domain.md §4：预筛（纯函数）。排除规则按顺序，命中即停。
import type { NormalizedOpportunity, Preference, PrefilterReason } from '@os/shared';

export interface PrefilterResult {
  readonly excludedReason: PrefilterReason | null;
  readonly ruleCategory: 'development' | 'automation' | null;
}

export type RuleCategory = NonNullable<PrefilterResult['ruleCategory']>;

const MIN_RULE_CATEGORY_HITS = 2;

function containsKeyword(text: string, keywords: readonly string[]): number {
  const lower = text.toLowerCase();
  return keywords.filter((keyword) => lower.includes(keyword.toLowerCase())).length;
}

export function prefilter(
  o: NormalizedOpportunity,
  pref: Preference,
  now: Date,
): PrefilterResult {
  if (o.deadlineAt !== null && o.deadlineAt.getTime() < now.getTime()) {
    return { excludedReason: 'expired', ruleCategory: null };
  }
  const titleAndDescription = `${o.title}\n${o.description}`;
  if (containsKeyword(titleAndDescription, pref.excludeKeywords) > 0) {
    return { excludedReason: 'excluded_keyword', ruleCategory: null };
  }
  if (o.budgetMaxCents !== null && o.budgetMaxCents < pref.minBudgetCents) {
    return { excludedReason: 'budget_below_min', ruleCategory: null };
  }
  if (o.sourceClosed) {
    return { excludedReason: 'source_closed', ruleCategory: null };
  }
  // 规则分类：统计双方命中的不同关键词数，一方 ≥2 且另一方 = 0 时返回该分类
  const developmentHits = containsKeyword(titleAndDescription, pref.developmentKeywords);
  const automationHits = containsKeyword(titleAndDescription, pref.automationKeywords);
  const ruleCategory: RuleCategory | null =
    developmentHits >= MIN_RULE_CATEGORY_HITS && automationHits === 0
      ? 'development'
      : automationHits >= MIN_RULE_CATEGORY_HITS && developmentHits === 0
        ? 'automation'
        : null;
  return { excludedReason: null, ruleCategory };
}
