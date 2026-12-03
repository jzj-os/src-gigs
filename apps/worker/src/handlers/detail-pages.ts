import type { RawListItem } from '@os/collectors';

// 交互式详情的页面归属分组（2026-12-03）：boss_zhipin 的详情靠点击当前
// DOM 里的卡片采集，而列表来自多个搜索入口——条目不在当前页面时点击必
// 超时。按"条目来自哪个列表页"分组，换组时重新导航到对应列表页再逐条
// 点击；没有归属信息的条目留在当前页面。
export interface DetailPageGroup {
  /** 该组条目所在的列表页 URL；null = 留在当前页面（无归属信息） */
  readonly listUrl: string | null;
  readonly items: readonly RawListItem[];
}

export function groupNewItemsByPage(
  items: readonly RawListItem[],
  listUrlByExternalId: ReadonlyMap<string, string>,
  recentIds: ReadonlySet<string>,
): DetailPageGroup[] {
  // key → 累积的条目数组；null 组用哨兵 key 区分，最后按首次出现顺序输出
  const CURRENT_PAGE_KEY = '\0current';
  const order: string[] = [];
  const itemsByKey = new Map<string, RawListItem[]>();
  for (const item of items) {
    if (recentIds.has(item.externalId)) {
      continue;
    }
    const listUrl = listUrlByExternalId.get(item.externalId) ?? null;
    const key = listUrl ?? CURRENT_PAGE_KEY;
    const existing = itemsByKey.get(key);
    itemsByKey.set(key, existing === undefined ? [item] : [...existing, item]);
    if (!order.includes(key)) {
      order.push(key);
    }
  }
  return order.map((key) => ({
    listUrl: key === CURRENT_PAGE_KEY ? null : key,
    items: itemsByKey.get(key) ?? [],
  }));
}
