import { createHash } from 'node:crypto';

// 10-rl-monitor.md「数据与变化判定」：条目身份键。
// 优先用业务 ID，再用稳定详情路径，最后用规范化标题、方向、发布时间的组合。
// 名额、倒计时、排序和未读标记不参与身份判定。

export type RlKeyKind = 'id' | 'path' | 'title';

export interface RlItemIdentity {
  readonly itemKey: string;
  readonly keyKind: RlKeyKind;
}

export interface RlItemIdentityInput {
  readonly id: string | null;
  readonly title: string;
  /** 已经过站内白名单过滤的链接；缺失或不安全为 null */
  readonly url: string | null;
  readonly direction?: string | null;
  readonly publishedAt?: string | null;
}

// 回退身份键统一用定长摘要：完整路径 / 标题本身存在条目的 url 与 title 字段里，
// 键不需要可读，也不能随路径或标题长度变长——契约对条目 ID 有 200 字符上限。
const KEY_HASH_LENGTH = 16;
// 任何非字母、非数字的字符（含空白、标点、全角符号）都不参与标题身份
const SEPARATOR_PATTERN = /[^\p{L}\p{N}]+/gu;

function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, KEY_HASH_LENGTH);
}

export function itemIdentity(item: RlItemIdentityInput): RlItemIdentity {
  if (item.id !== null && item.id !== '') return { itemKey: item.id, keyKind: 'id' };
  const path = stablePathOf(item.url);
  if (path !== null) return { itemKey: `path:${shortHash(path)}`, keyKind: 'path' };
  const combo = [
    normalizeTitle(item.title),
    item.direction ?? '',
    normalizeInstant(item.publishedAt),
  ].join('|');
  return { itemKey: `title:${shortHash(combo)}`, keyKind: 'title' };
}

/** 稳定详情路径：只取路径部分（去掉查询参数、锚点与末尾斜杠）；只有域名的不算 */
function stablePathOf(url: string | null): string | null {
  if (url === null || url === '') return null;
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '');
    return pathname === '' ? null : pathname;
  } catch {
    return null;
  }
}

function normalizeTitle(title: string): string {
  const stripped = title.normalize('NFKC').replace(SEPARATOR_PATTERN, '').toLowerCase();
  // 只含符号、表情的标题剥离后是空串，会让不同条目坍缩成同一个身份：退回原标题（仅做 NFKC 与去空白）
  return stripped === '' ? title.normalize('NFKC').replace(/\s+/g, '') : stripped;
}

/** 发布时间归一为时间戳（毫秒）：等价的时区写法得到同一个键 */
function normalizeInstant(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return '';
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? iso : String(ms);
}
