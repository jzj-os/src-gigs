import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createProgrammerInnAdapter } from './adapter';

// T-13：以 fixtures/programmer_inn/sample-*.html（真实页面脱敏裁剪样例）为输入。
const FIXTURE_DIR = path.resolve(import.meta.dirname, '../../../../fixtures/programmer_inn');

function readFixture(name: string): string {
  return readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
}

const LIST_HTML = readFixture('sample-list.html');
const DETAIL_HTML = readFixture('sample-detail-open.html');
const DETAIL_CLOSED_HTML = readFixture('sample-detail-closed.html');
const LIST_URL = 'https://job.proginn.com/job/';
const DETAIL_URL = 'https://job.proginn.com/d/5af3107aa273';
const NOW = new Date('2026-11-28T04:00:00.000Z');

const adapter = createProgrammerInnAdapter();

describe('ProgrammerInnAdapter', () => {
  it('元信息：来源码、白名单、登录与验证页配置', () => {
    expect(adapter.sourceCode).toBe('programmer_inn');
    expect(adapter.allowedHosts).toEqual(['job.proginn.com', 'www.proginn.com']);
    expect(adapter.loginUrl).toBe('https://www.proginn.com/user/register');
    expect(adapter.loginUrlPattern.test('https://www.proginn.com/user/register')).toBe(true);
    expect(adapter.loginUrlPattern.test('https://www.proginn.com/user/login?next=/job/')).toBe(
      true,
    );
    expect(adapter.loginUrlPattern.test('https://www.proginn.com/user/profile')).toBe(false);
    expect(adapter.sessionCheckUrl).toBe('https://job.proginn.com/job/');
    expect(adapter.challengeSelectors).toEqual([]);
  });

  describe('isLoggedIn', () => {
    it('列表页含职位卡片时返回 true（公开浏览即会话正常）', () => {
      expect(adapter.isLoggedIn(LIST_HTML)).toBe(true);
    });

    it('页面无职位卡片时返回 false（被拦截或结构变化）', () => {
      expect(adapter.isLoggedIn('<html><body><div class="main"></div></body></html>')).toBe(false);
    });
  });

  describe('parseExternalId', () => {
    it.each([
      ['https://job.proginn.com/d/5af3107aa273', '5af3107aa273'],
      ['https://job.proginn.com/d/5af3107aa273?from=list', '5af3107aa273'],
      ['https://job.proginn.com/job/detail/5af3107aa273', '5af3107aa273'],
    ])('职位 URL %s 提取外部 ID', (url, expected) => {
      expect(adapter.parseExternalId(url)).toBe(expected);
    });

    it.each([
      'https://job.proginn.com/job/',
      'https://job.proginn.com/company/10000',
      'https://www.proginn.com/d/5af3107aa273',
      'https://example.com/d/5af3107aa273',
      'not-a-url',
    ])('非职位 URL %s 返回 null', (url) => {
      expect(adapter.parseExternalId(url)).toBeNull();
    });
  });
});
