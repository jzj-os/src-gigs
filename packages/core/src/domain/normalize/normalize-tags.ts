// 03-domain.md §2：标签标准化。小写、去重、去空，最多 20 个。
export const MAX_TAGS = 20;

export function normalizeTags(tags: readonly string[]): string[] {
  const cleaned = tags
    .map((tag) => tag.trim().toLowerCase())
    .filter((tag) => tag.length > 0);
  return [...new Set(cleaned)].slice(0, MAX_TAGS);
}
