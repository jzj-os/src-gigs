// 03-domain.md §2：HTML 转纯文本（保留换行），NFKC 规范化，
// 合并连续空白，截断到 50000 字。
const MAX_TEXT_LENGTH = 50000;

// 产生换行的标签；其余标签直接去除
const LINE_BREAK_TAGS = /<br\s*\/?>|<\/(p|div|li|tr|h[1-6]|blockquote|section)>/gi;

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export function cleanText(input: string): string {
  const withBreaks = input.replace(LINE_BREAK_TAGS, '\n');
  const stripped = withBreaks.replace(/<[^>]*>/g, '');
  const decoded = stripped.replace(
    /&(nbsp|amp|lt|gt|quot|apos);/g,
    (match: string, name: string): string => ENTITIES[name] ?? match,
  );
  const normalized = decoded.normalize('NFKC');
  const collapsed = normalized
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
  return collapsed.slice(0, MAX_TEXT_LENGTH);
}
