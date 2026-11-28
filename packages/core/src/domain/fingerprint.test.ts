import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { fingerprint } from './fingerprint';

describe('fingerprint', () => {
  it('相同标题与描述产生相同指纹', () => {
    expect(fingerprint('开发小程序', '需要微信小程序开发')).toBe(
      fingerprint('开发小程序', '需要微信小程序开发'),
    );
  });

  it('对空白和标点差异不敏感', () => {
    const a = fingerprint('开发小程序！', '需要，微信小程序开发。');
    const b = fingerprint('开发小程序', '需要微信小程序开发');
    expect(a).toBe(b);
  });

  it('空白差异（多空格、换行）不改变指纹', () => {
    const a = fingerprint('开发  小程序', '需要\n微信小程序\n开发');
    const b = fingerprint('开发小程序', '需要微信小程序开发');
    expect(a).toBe(b);
  });

  it('大小写不敏感（NFKC + lowerCase）', () => {
    expect(fingerprint('Node.js 开发', 'API')).toBe(fingerprint('nodejs 开发', 'api'));
  });

  it('描述只取前 300 字参与计算', () => {
    const prefix = '长'.repeat(300);
    expect(fingerprint('t', prefix + '尾部不同')).toBe(fingerprint('t', prefix + '尾部变化'));
  });

  it('内容不同则指纹不同', () => {
    expect(fingerprint('a', 'b')).not.toBe(fingerprint('c', 'b'));
  });

  it('返回 sha256 十六进制摘要', () => {
    const expected = createHash('sha256').update('t|b').digest('hex');
    expect(fingerprint('t', 'b')).toBe(expected);
  });
});
