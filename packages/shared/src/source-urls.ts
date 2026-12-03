// 06-collector.md §8：URL → 来源与外部 ID 的匹配规则。
// server 不能 import collectors，所以规则放在 shared，Adapter 也引用这份规则。

export type KnownSourceCode = 'programmer_inn' | 'zbj_jianzhi' | 'boss_zhipin';

export interface SourceUrlMatch {
  readonly sourceCode: KnownSourceCode;
  readonly externalId: string;
}

// 每个来源一个正则，第一个捕获组为外部 ID。
// T-13 已用真实平台 URL 校正：客栈接单侧为 job.proginn.com 兼职招聘，
// 详情 /d/<hex> 或 /job/detail/<hex>。
// zbj_jianzhi：八戒兼职（jianzhi.zbj.com），岗位详情 /gangwei/<数字id>.html。
// 猪八戒开发任务来源已放弃删除（2026-11-30）。
// boss_zhipin：Boss直聘（www.zhipin.com），职位详情 /job_detail/<字母数字id>.html。
export const SOURCE_URL_PATTERNS: Readonly<Record<KnownSourceCode, RegExp>> = {
  programmer_inn: /^https?:\/\/job\.proginn\.com\/(?:d|job\/detail)\/([a-f0-9]{6,})(?:[/?#]|$)/,
  zbj_jianzhi: /^https?:\/\/jianzhi\.zbj\.com\/gangwei\/(\d+)\.html/,
  boss_zhipin: /^https?:\/\/(?:www\.)?zhipin\.com\/job_detail\/([0-9a-zA-Z_-]+)\.html/,
};

const KNOWN_SOURCES: readonly KnownSourceCode[] = ['programmer_inn', 'zbj_jianzhi', 'boss_zhipin'];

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
