// 03-domain.md §2：预算解析。返回 { minCents, maxCents, text }。
// 支持 `5000`、`¥5,000`、`5000-10000`、`5千-1万`、`1.5万`、`1-6K`（T-13 客栈薪资格式）、
// `3000元以下`（min=null）、`10000以上`（max=null）、`面议`（都为 null）。
// 无法解析时都为 null，保留 text。
export interface ParsedBudget {
  readonly minCents: number | null;
  readonly maxCents: number | null;
  readonly text: string;
}

const UNIT_MULTIPLIERS: Record<string, number> = {
  千: 1000,
  万: 10000,
  K: 1000,
  k: 1000,
};

// 数字（可含千分位逗号与小数）+ 可选千万/K 单位 + 可选"元"
const AMOUNT_PATTERN = /([0-9][0-9,.]*)\s*(千|万|[Kk])?\s*元?/;

const NEGOTIABLE_PATTERN = /面议/;

function parseAmount(raw: string): number | null {
  const match = AMOUNT_PATTERN.exec(raw);
  if (match === null) return null;
  const numberPart = match[1];
  if (numberPart === undefined) return null;
  const value = Number.parseFloat(numberPart.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  const unit = match[2];
  const multiplier = unit === undefined ? 1 : (UNIT_MULTIPLIERS[unit] ?? 1);
  const yuan = value * multiplier;
  return Math.round(yuan * 100); // 02-data-model.md §1：金额以分存储
}

export function parseBudget(text: string): ParsedBudget {
  if (NEGOTIABLE_PATTERN.test(text)) {
    return { minCents: null, maxCents: null, text };
  }
  const rangeMatch =
    /^(.*?[0-9][0-9,.]*\s*(千|万|[Kk])?\s*元?)\s*[-~—至到]\s*(([0-9][0-9,.]*)\s*(千|万|[Kk])?\s*元?.*$)/.exec(
      text,
    );
  if (rangeMatch !== null) {
    // 缩写区间（"1-6K"、"5-10万"）：左侧无单位时继承右侧单位
    const minText =
      rangeMatch[2] === undefined && rangeMatch[5] !== undefined
        ? `${rangeMatch[1] ?? ''}${rangeMatch[5]}`
        : (rangeMatch[1] ?? '');
    const min = parseAmount(minText);
    const max = parseAmount(rangeMatch[3] ?? '');
    if (min !== null && max !== null) {
      return { minCents: Math.min(min, max), maxCents: Math.max(min, max), text };
    }
  }
  const maxOnlyMatch = /([0-9][0-9,.]*)\s*(千|万)?\s*元?\s*(以下|以内)/.exec(text);
  if (maxOnlyMatch !== null) {
    const max = parseAmount(maxOnlyMatch[0] ?? '');
    if (max !== null) return { minCents: null, maxCents: max, text };
  }
  const minOnlyMatch = /([0-9][0-9,.]*)\s*(千|万)?\s*元?\s*(以上|不低于)/.exec(text);
  if (minOnlyMatch !== null) {
    const min = parseAmount(minOnlyMatch[0] ?? '');
    if (min !== null) return { minCents: min, maxCents: null, text };
  }
  const single = parseAmount(text);
  // 单个金额视为固定预算：min = max（设计未明确，采用此解释）
  if (single !== null) return { minCents: single, maxCents: single, text };
  return { minCents: null, maxCents: null, text };
}
