// 06-collector.md §7：source:capture 保存前脱敏。
// 删除 <script> 标签，手机号（1[3-9]\d{9}）与邮箱替换为 ***。
const SCRIPT_TAG_PATTERN = /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;
const PHONE_PATTERN = /1[3-9]\d{9}/g;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const MASK = '***';

export function sanitizeForFixture(html: string): string {
  return html
    .replace(SCRIPT_TAG_PATTERN, '')
    .replace(PHONE_PATTERN, MASK)
    .replace(EMAIL_PATTERN, MASK);
}
