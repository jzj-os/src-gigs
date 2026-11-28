import { formatMoney, formatMoneyRange } from '../utils/format';

// 08-web.md §1：金额展示组件，title 提示原始 budgetText
export function Money({ cents }: { cents: number | null }): React.JSX.Element {
  return <span>{formatMoney(cents)}</span>;
}

export function BudgetText({
  minCents,
  maxCents,
  budgetText,
}: {
  minCents: number | null;
  maxCents: number | null;
  budgetText: string | null;
}): React.JSX.Element {
  return <span>{formatMoneyRange(minCents, maxCents, budgetText)}</span>;
}
