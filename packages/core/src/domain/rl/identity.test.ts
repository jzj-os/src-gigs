import { describe, expect, it } from 'vitest';

import { identityDigest, verifyIdentity } from './identity';

// 10-rl-monitor.md「每轮流程和人工登录」：首次绑定由本人核对账号，
// 后续比对页面稳定身份标识的本地摘要；身份不符或无法确认时不采集、不覆盖历史。
describe('identityDigest（身份标识的本地摘要）', () => {
  it('同一标识摘要稳定，不同标识摘要不同', () => {
    expect(identityDigest('expert-1001')).toBe(identityDigest('expert-1001'));
    expect(identityDigest('expert-1001')).not.toBe(identityDigest('expert-1002'));
  });

  it('摘要是十六进制 SHA-256，且不包含原始标识', () => {
    const digest = identityDigest('13800138000');

    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).not.toContain('13800138000');
  });
});

describe('verifyIdentity（页面身份与已绑定摘要比对）', () => {
  it.each<[string, string | null, string | null, string]>([
    ['未绑定（首次使用）', null, 'expert-1001', 'unbound'],
    ['页面读不到身份标识', identityDigest('expert-1001'), null, 'unknown'],
    ['未绑定且读不到身份', null, null, 'unbound'],
    ['与绑定的一致', identityDigest('expert-1001'), 'expert-1001', 'match'],
    ['切到了其他身份', identityDigest('expert-1001'), 'expert-2002', 'mismatch'],
    ['页面标识为空串视为读不到', identityDigest('expert-1001'), '', 'unknown'],
  ])('%s → %s', (_label, bound, pageMarker, expected) => {
    expect(verifyIdentity(bound, pageMarker)).toBe(expected);
  });
});
