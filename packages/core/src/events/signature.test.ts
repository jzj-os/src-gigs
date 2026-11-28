import { describe, expect, it } from 'vitest';

import { sign, verify, SIGNATURE_TOLERANCE_SECONDS } from './signature';

// 07-api.md §4：Webhook 签名 v1=<hex(hmac_sha256(secret, `${timestamp}.${body}`))>；
// 接收方规则：时间戳差 ≤300 秒、常量时间比较。

const SECRET = 'whsec_test_secret';
const BODY = JSON.stringify({ eventId: 'e1', eventType: 'opportunity.qualified' });
const NOW = new Date('2026-11-29T12:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

describe('sign', () => {
  it('返回 v1= 前缀的 hmac_sha256 十六进制签名', () => {
    const signature = sign(SECRET, NOW_SECONDS, BODY);

    expect(signature).toMatch(/^v1=[0-9a-f]{64}$/);
  });

  it('相同输入签名一致，不同 body 签名不同', () => {
    const a = sign(SECRET, NOW_SECONDS, BODY);
    const b = sign(SECRET, NOW_SECONDS, BODY);
    const c = sign(SECRET, NOW_SECONDS, `${BODY} `);

    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('timestamp 参与签名（拼接在 body 前）', () => {
    const atNow = sign(SECRET, NOW_SECONDS, BODY);
    const atLater = sign(SECRET, NOW_SECONDS + 1, BODY);

    expect(atNow).not.toBe(atLater);
  });
});

describe('verify', () => {
  const headers = (timestamp: number, signature: string) => ({
    'x-orderscout-timestamp': String(timestamp),
    'x-orderscout-signature': signature,
  });

  it('签名与验签往返成功', () => {
    const signature = sign(SECRET, NOW_SECONDS, BODY);

    expect(verify(SECRET, headers(NOW_SECONDS, signature), BODY, NOW)).toBe(true);
  });

  it('body 被篡改时验签失败', () => {
    const signature = sign(SECRET, NOW_SECONDS, BODY);

    expect(verify(SECRET, headers(NOW_SECONDS, signature), `${BODY} `, NOW)).toBe(false);
  });

  it('secret 不同时验签失败', () => {
    const signature = sign(SECRET, NOW_SECONDS, BODY);

    expect(verify('whsec_other', headers(NOW_SECONDS, signature), BODY, NOW)).toBe(false);
  });

  it('时间戳相差超过 300 秒时验签失败（过期）', () => {
    const stale = new Date(NOW.getTime() - (SIGNATURE_TOLERANCE_SECONDS + 1) * 1000);
    const signature = sign(SECRET, Math.floor(stale.getTime() / 1000), BODY);

    expect(verify(SECRET, headers(Math.floor(stale.getTime() / 1000), signature), BODY, NOW)).toBe(
      false,
    );
  });

  it('时间戳相差恰好 300 秒时验签成功（边界含）', () => {
    const boundary = new Date(NOW.getTime() - SIGNATURE_TOLERANCE_SECONDS * 1000);
    const seconds = Math.floor(boundary.getTime() / 1000);
    const signature = sign(SECRET, seconds, BODY);

    expect(verify(SECRET, headers(seconds, signature), BODY, NOW)).toBe(true);
  });

  it.each([
    ['缺少时间戳头', { 'x-orderscout-signature': 'v1=00' }],
    ['缺少签名头', { 'x-orderscout-timestamp': String(NOW_SECONDS) }],
    ['时间戳不是数字', { 'x-orderscout-timestamp': 'abc', 'x-orderscout-signature': 'v1=00' }],
    [
      '签名不是 v1= 前缀',
      { 'x-orderscout-timestamp': String(NOW_SECONDS), 'x-orderscout-signature': 'xx=00' },
    ],
    [
      '签名不是十六进制',
      {
        'x-orderscout-timestamp': String(NOW_SECONDS),
        'x-orderscout-signature': `v1=${'z'.repeat(64)}`,
      },
    ],
  ])('%p 时验签失败且不抛异常', (_label, badHeaders) => {
    expect(verify(SECRET, badHeaders, BODY, NOW)).toBe(false);
  });
});
