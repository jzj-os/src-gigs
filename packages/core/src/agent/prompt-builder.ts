// 05-agent.md §4.2：用户提示词组装。字段顺序固定，相同输入生成相同文本。
import type { Preference } from '@os/shared';

// 05-agent.md §3 AnalysisContext.opportunity
export type PromptOpportunity = {
  title: string;
  description: string;
  sourceCode: string;
  budgetText: string | null;
  budgetMinCents: number | null;
  budgetMaxCents: number | null;
  durationDays: number | null;
  deadlineAt: string | null;
  publishedAt: string | null;
  tags: string[];
  detailText: string | null;
};

export type PromptContext = {
  opportunity: PromptOpportunity;
  preference: Pick<Preference, 'skills' | 'tools' | 'profileText'>;
  now: string;
};

// 05-agent.md §4.2：注入防护——商机文本中提前闭合标签的写法替换为全角小于号
const OPEN_TAG = '<opportunity';
const CLOSE_TAG = '</opportunity';

// 05-agent.md §4.2：用户提示词总长上限；超限时先截 detailText 再截 description
export const MAX_USER_PROMPT_LENGTH = 20000;
const TRUNCATED_SUFFIX = '（已截断）';
const UNKNOWN = '未知';

export function escapeOpportunityText(text: string): string {
  return text
    .replaceAll(OPEN_TAG, `＜${OPEN_TAG.slice(1)}`)
    .replaceAll(CLOSE_TAG, `＜${CLOSE_TAG.slice(1)}`);
}

function formatYuan(cents: number): string {
  const yuan = cents / 100;
  return Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2);
}

function budgetLine(opportunity: PromptOpportunity): string {
  const { budgetText, budgetMinCents: min, budgetMaxCents: max } = opportunity;
  if (min === null && max === null) {
    return UNKNOWN;
  }
  const parts: string[] = [];
  if (min !== null && max !== null) {
    parts.push(`${formatYuan(min)}-${formatYuan(max)} 元`);
  } else if (min !== null) {
    parts.push(`${formatYuan(min)} 元起`);
  } else {
    parts.push(`最高 ${formatYuan(max ?? 0)} 元`);
  }
  return budgetText === null ? (parts[0] ?? UNKNOWN) : `${parts[0]}（原文：${budgetText}）`;
}

type PromptTexts = {
  description: string;
  detailText: string | null;
};

function render(ctx: PromptContext, texts: PromptTexts): string {
  const { opportunity: opp, preference, now } = ctx;
  const lines = [
    '## 开发者画像',
    `擅长：${preference.skills.strong.join('、')}`,
    `熟悉：${preference.skills.familiar.join('、')}`,
    `不接：${preference.skills.avoid.join('、')}`,
    ...(preference.profileText === '' ? [] : [`画像自述：${preference.profileText}`]),
    `常用 AI 工具：${preference.tools.join('、')}`,
    '',
    '## 当前时间',
    now,
    '',
    '## 需求',
    `<opportunity source="${opp.sourceCode}">`,
    `标题：${opp.title}`,
    `预算：${budgetLine(opp)}`,
    `期望周期：${opp.durationDays === null ? UNKNOWN : `${opp.durationDays} 天`}`,
    `截止时间：${opp.deadlineAt ?? UNKNOWN}`,
    `标签：${opp.tags.length > 0 ? opp.tags.join(', ') : UNKNOWN}`,
    '描述：',
    texts.description,
  ];
  if (texts.detailText !== null) {
    lines.push('详情页正文：', texts.detailText);
  }
  lines.push('</opportunity>', '', '请按技能说明输出 JSON。');
  return lines.join('\n');
}

function truncateToLimit(text: string, overflow: number): { text: string; overflow: number } {
  if (text.length === 0 || overflow <= 0) {
    return { text, overflow };
  }
  // 截掉的字符数要抵消追加的"（已截断）"标记，才能让总长回落到上限内
  const cut = Math.min(text.length, overflow + TRUNCATED_SUFFIX.length);
  const reduced = overflow - (cut - TRUNCATED_SUFFIX.length);
  return { text: text.slice(0, text.length - cut) + TRUNCATED_SUFFIX, overflow: reduced };
}

export function buildUserPrompt(ctx: PromptContext): string {
  const full = render(ctx, {
    description: escapeOpportunityText(ctx.opportunity.description),
    detailText:
      ctx.opportunity.detailText === null
        ? null
        : escapeOpportunityText(ctx.opportunity.detailText),
  });
  if (full.length <= MAX_USER_PROMPT_LENGTH) {
    return full;
  }
  let overflow = full.length - MAX_USER_PROMPT_LENGTH;
  const detail = truncateToLimit(
    ctx.opportunity.detailText === null ? '' : escapeOpportunityText(ctx.opportunity.detailText),
    overflow,
  );
  overflow = detail.overflow;
  const description = truncateToLimit(escapeOpportunityText(ctx.opportunity.description), overflow);
  return render(ctx, {
    description: description.text,
    detailText: ctx.opportunity.detailText === null ? null : detail.text,
  });
}
