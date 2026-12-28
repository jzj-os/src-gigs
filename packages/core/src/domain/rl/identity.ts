import { createHash } from 'node:crypto';

// 10-rl-monitor.md「每轮流程和人工登录」：首次绑定由本人核对账号；
// 之后每轮比对页面稳定身份标识的本地摘要。身份不符或无法确认时不采集、不覆盖历史。
// 数据库只保存摘要，不保存原始标识（手机号、昵称等）。

const DIGEST_NAMESPACE = 'rl-monitor:identity:v1:';

export type IdentityVerdict = 'match' | 'unbound' | 'mismatch' | 'unknown';

/** 页面稳定身份标识的本地摘要（SHA-256，带命名空间前缀） */
export function identityDigest(marker: string): string {
  return createHash('sha256').update(`${DIGEST_NAMESPACE}${marker}`).digest('hex');
}

/**
 * 比对页面身份与已绑定摘要。
 * unbound=尚未绑定（提示本人核对后绑定）；unknown=页面读不到身份标识；
 * mismatch=与绑定的身份不一致（可能是同站切了账号）；match=一致。
 */
export function verifyIdentity(
  boundDigest: string | null,
  pageMarker: string | null,
): IdentityVerdict {
  if (boundDigest === null) return 'unbound';
  if (pageMarker === null || pageMarker === '') return 'unknown';
  return identityDigest(pageMarker) === boundDigest ? 'match' : 'mismatch';
}
