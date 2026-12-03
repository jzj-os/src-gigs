import type { RawListItem, SourceAdapter } from '@os/collectors';
import type { SourceConfig } from '@os/shared';

// 采集入口合并（2026-12-03）：config.listUrls + 关键词搜索入口。
// Adapter 实现了 buildSearchUrls 时，每个 searchKeyword 转成一条搜索
// 列表入口追加在 listUrls 之后；整体按 URL 去重保持顺序。
export function effectiveListUrls(adapter: SourceAdapter, config: SourceConfig): string[] {
  const keywords = config.searchKeywords ?? [];
  const searchUrls = adapter.buildSearchUrls?.(keywords) ?? [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const url of [...config.listUrls, ...searchUrls]) {
    if (!seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  }
  return urls;
}

// 多入口条目交错（2026-12-03）：按入口顺序拼接时，第一个入口会独占
// maxItemsPerRun 配额（boss_zhipin 兼职 tab 一页就有 30+ 条，关键词条目
// 永远轮不到详情阶段）。按"每轮取各入口下一条"交错，保证每个入口都有
// 条目进入详情阶段。
export function interleaveByEntry(entries: readonly (readonly RawListItem[])[]): RawListItem[] {
  const result: RawListItem[] = [];
  const maxLen = entries.reduce((max, entry) => Math.max(max, entry.length), 0);
  for (let i = 0; i < maxLen; i += 1) {
    for (const entry of entries) {
      const item = entry[i];
      if (item !== undefined) {
        result.push(item);
      }
    }
  }
  return result;
}
