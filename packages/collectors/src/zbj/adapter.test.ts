import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { zbjAdapter } from './adapter';

// 06 §3：zbj Adapter 用脱敏采样 Fixture 离线测试（真实页面裁剪，手机号/邮箱已替换为 ***）。
const FIXTURES_DIR = path.resolve(import.meta.dirname, '../../../../fixtures/zbj');
const readFixture = (name: string): string => readFileSync(path.join(FIXTURES_DIR, name), 'utf8');

describe('ZbjAdapter 元信息', () => {
  it('来源码、白名单、登录页与会话检查配置', () => {
    expect(zbjAdapter.sourceCode).toBe('zbj');
    expect(zbjAdapter.allowedHosts).toEqual(['www.zbj.com']);
    expect(zbjAdapter.loginUrl).toBe('https://account.zbj.com/login');
    expect(zbjAdapter.sessionCheckUrl).toBe('https://www.zbj.com/xq/wzkf/');
    expect(zbjAdapter.challengeSelectors).toEqual([]);
  });

  it('loginUrlPattern 匹配登录页及其带参数的形式', () => {
    expect(zbjAdapter.loginUrlPattern.test('https://account.zbj.com/login')).toBe(true);
    expect(zbjAdapter.loginUrlPattern.test('https://account.zbj.com/login?service=xq')).toBe(true);
    expect(zbjAdapter.loginUrlPattern.test('https://account.zbj.com/login/')).toBe(true);
  });

  it('loginUrlPattern 不误伤其他 zbj 页面（verify.zbj.com 验证页由 guards 关键词覆盖）', () => {
    expect(zbjAdapter.loginUrlPattern.test('https://verify.zbj.com/captcha')).toBe(false);
    expect(zbjAdapter.loginUrlPattern.test('https://www.zbj.com/xq/wzkf/')).toBe(false);
  });
});

describe('ZbjAdapter.parseExternalId', () => {
  it.each([
    ['https://www.zbj.com/xq/cnnKaPYQ9IiMJVFp.html', 'cnnKaPYQ9IiMJVFp'],
    ['https://www.zbj.com/xq/1ZyVFWMUvjp2geuT.html?from=list', '1ZyVFWMUvjp2geuT'],
    ['https://trade.zbj.com/xq/Ab12Cd34Ef.html', 'Ab12Cd34Ef'],
  ])('需求详情 URL %s 提取外部 ID', (url, expected) => {
    expect(zbjAdapter.parseExternalId(url)).toBe(expected);
  });

  it.each([
    'https://www.zbj.com/xq/wzkf/',
    'https://www.zbj.com/xq/cnnKaPYQ9IiMJVFp',
    'https://www.zbj.com/task/cnnKaPYQ9IiMJVFp.html',
    'https://example.com/xq/cnnKaPYQ9IiMJVFp.html',
    '不是链接',
  ])('非本站需求 URL %s 返回 null', (url) => {
    expect(zbjAdapter.parseExternalId(url)).toBeNull();
  });
});

describe('ZbjAdapter.isLoggedIn', () => {
  it('需求大厅页面含需求卡片时返回 true（匿名可浏览）', () => {
    expect(zbjAdapter.isLoggedIn(readFixture('sample-list.html'))).toBe(true);
  });

  it('页面无需求卡片（被风控拦截或结构变化）时返回 false', () => {
    expect(
      zbjAdapter.isLoggedIn('<html><body><div class="error-page">访问异常</div></body></html>'),
    ).toBe(false);
    expect(zbjAdapter.isLoggedIn('<html><body></body></html>')).toBe(false);
  });
});
