import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createZbjJianzhiAdapter } from './adapter';

// 八戒兼职 Adapter：以 fixtures/zbj_jianzhi/sample-*.html（真实页面脱敏裁剪样例）为输入。
const FIXTURE_DIR = path.resolve(import.meta.dirname, '../../../../fixtures/zbj_jianzhi');

function readFixture(name: string): string {
  return readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
}

const LIST_HTML = readFixture('sample-list.html');

const adapter = createZbjJianzhiAdapter();

describe('ZbjJianzhiAdapter', () => {
  it('元信息：来源码、白名单、登录与验证页配置', () => {
    expect(adapter.sourceCode).toBe('zbj_jianzhi');
    expect(adapter.allowedHosts).toEqual(['jianzhi.zbj.com']);
    expect(adapter.loginUrl).toBe('https://jianzhi.zbj.com/');
    expect(adapter.loginUrlPattern.test('https://jianzhi.zbj.com/login')).toBe(true);
    expect(adapter.loginUrlPattern.test('https://jianzhi.zbj.com/register?next=/')).toBe(true);
    expect(adapter.loginUrlPattern.test('https://jianzhi.zbj.com/search.html?keyword=AI')).toBe(
      false,
    );
    expect(adapter.sessionCheckUrl).toBe('https://jianzhi.zbj.com/search.html?keyword=AI');
    expect(adapter.challengeSelectors).toEqual([]);
  });

  describe('isLoggedIn', () => {
    it('列表页含职位卡片时返回 true（匿名浏览即会话正常）', () => {
      expect(adapter.isLoggedIn(LIST_HTML)).toBe(true);
    });

    it('页面无职位卡片时返回 false（被拦截或结构变化）', () => {
      expect(adapter.isLoggedIn('<html><body><div class="main"></div></body></html>')).toBe(false);
    });
  });

  describe('parseExternalId', () => {
    it.each([
      ['https://jianzhi.zbj.com/gangwei/105065.html', '105065'],
      ['https://jianzhi.zbj.com/gangwei/105065.html?from=list', '105065'],
      ['http://jianzhi.zbj.com/gangwei/97593.html', '97593'],
    ])('岗位 URL %s 提取外部 ID', (url, expected) => {
      expect(adapter.parseExternalId(url)).toBe(expected);
    });

    it.each([
      'https://jianzhi.zbj.com/search.html?keyword=AI',
      'https://jianzhi.zbj.com/gangwei/abc.html',
      'https://www.zbj.com/gangwei/105065.html',
      'https://example.com/gangwei/105065.html',
      'not-a-url',
    ])('非岗位 URL %s 返回 null', (url) => {
      expect(adapter.parseExternalId(url)).toBeNull();
    });
  });
});
