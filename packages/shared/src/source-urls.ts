// 06-collector.md §8：URL → 来源与外部 ID 的匹配规则。
// server 不能 import collectors，所以规则放在 shared，Adapter 也引用这份规则。

export type KnownSourceCode = 'programmer_inn' | 'zbj';

export interface SourceUrlMatch {
  readonly sourceCode: KnownSourceCode;
  readonly externalId: string;
}

// 每个来源一个正则，第一个捕获组为外部 ID。
// 程序员客栈与猪八戒的真实订单 URL 结构未验证（PRD §9），
// 以下是宽松占位规则，等负责人提供 Fixture 后校正。
export const SOURCE_URL_PATTERNS: Readonly<Record<KnownSourceCode, RegExp>> = {
  // TODO(T-13): 用 source:capture 保存的真实 URL 校正（当前：proginn 域名路径含数字 ID）
  programmer_inn: /proginn\.[^/\s]+\/(?:[^?\s]*\/)?(\d{3,})(?:[/?#]|$)/,
  // TODO(T-17): 用 source:capture 保存的真实 URL 校正（当前：zbj.com 路径含数字 ID）
  zbj: /^https?:\/\/(?:[^/\s]+\.)?zbj\.com\/(?:[^?\s]*\/)?(\d{4,})/,
};

const KNOWN_SOURCES: readonly KnownSourceCode[] = ['programmer_inn', 'zbj'];

/** 按 programmer_inn、zbj 的顺序逐个匹配，全部不匹配返回 null */
export function matchSourceUrl(url: string): SourceUrlMatch | null {
  for (const sourceCode of KNOWN_SOURCES) {
    const externalId = parseExternalId(sourceCode, url);
    if (externalId !== null) {
      return { sourceCode, externalId };
    }
  }
  return null;
}

/** 指定来源的规则匹配；非该来源的 URL 或不含 ID 时返回 null */
export function parseExternalId(sourceCode: string, url: string): string | null {
  const pattern = SOURCE_URL_PATTERNS[sourceCode as KnownSourceCode];
  if (pattern === undefined) {
    return null;
  }
  const matched = pattern.exec(url);
  return matched?.[1] ?? null;
}
