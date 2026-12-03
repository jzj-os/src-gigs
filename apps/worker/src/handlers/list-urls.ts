import type { SourceAdapter } from '@os/collectors';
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
