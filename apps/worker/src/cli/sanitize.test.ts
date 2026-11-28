import { describe, expect, it } from 'vitest';

import { sanitizeForFixture } from './sanitize';

describe('CLI fixture 脱敏（06 §7 source:capture）', () => {
  it('删除 <script> 标签', () => {
    const html = '<html><body><script>alert(1)</script><p>内容</p></body></html>';
    const clean = sanitizeForFixture(html);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('alert(1)');
    expect(clean).toContain('<p>内容</p>');
  });

  it('手机号（1[3-9]开头 11 位）替换为 ***', () => {
    const html = '<p>联系人 13812345678 与 15987654321</p>';
    const clean = sanitizeForFixture(html);
    expect(clean).not.toContain('13812345678');
    expect(clean).not.toContain('15987654321');
    expect(clean).toContain('***');
  });

  it('非手机号的 11 位数字不受影响', () => {
    const html = '<p>订单编号 20231128001</p>';
    expect(sanitizeForFixture(html)).toContain('20231128001');
  });

  it('邮箱替换为 ***', () => {
    const html = '<p>邮箱 user@example.com 结束</p>';
    const clean = sanitizeForFixture(html);
    expect(clean).not.toContain('user@example.com');
    expect(clean).toContain('***');
  });

  it('组合脱敏：script、手机号、邮箱同时处理', () => {
    const html =
      '<html><head><script src="/a.js"></script></head><body>13812345678 a@b.co</body></html>';
    const clean = sanitizeForFixture(html);
    expect(clean).not.toContain('script');
    expect(clean).not.toContain('13812345678');
    expect(clean).not.toContain('a@b.co');
    expect(clean).toContain('***');
  });
});
