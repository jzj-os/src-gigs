import { stripUnsafeCharacters } from '@os/shared';

// 10-rl-monitor.md「数据边界」：平台页面上的文本在入库前清理成单行纯文本。
// 换行能伪造报告里的一行，终端转义序列能操控终端——这些字符对「标题是什么」
// 没有信息量，入库时一律去掉（字符级规则见 @os/shared 的 stripUnsafeCharacters）。

const WHITESPACE_PATTERN = /\s+/g;
export const UNTITLED = '（无标题）';

/** 去掉不安全字符、折叠空白、修剪首尾；清理后为空返回 null */
export function cleanPlatformText(text: string | null): string | null {
  if (text === null) return null;
  const cleaned = stripUnsafeCharacters(text).replace(WHITESPACE_PATTERN, ' ').trim();
  return cleaned === '' ? null : cleaned;
}

/** 必填的平台文本（标题）：清理后为空时用占位符，保证契约的非空约束 */
export function cleanPlatformTitle(title: string): string {
  return cleanPlatformText(title) ?? UNTITLED;
}
